/** Clients : liste, fiche, création, doublons. `clientForRequest` transforme une demande en client. */
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { emailKey, isEmail, phoneKey, prettyPhone } from "../shared/contact";
import { fail, mutation, query } from "./lib/functions";
import { clean, log, must, optional, todayParis } from "./model/core";

const fields = {
  name: v.string(),
  kind: v.union(v.literal("particulier"), v.literal("entreprise")),
  contactName: v.optional(v.string()),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  address: v.optional(v.string()),
  siret: v.optional(v.string()),
  notes: v.optional(v.string()),
};

/** Coordonnées vérifiées. Un téléphone illisible est refusé : il ne servirait ni à appeler ni à écrire. */
export function checkContact(a: { email?: string; phone?: string }): { email?: string; phone?: string } {
  const email = emailKey(a.email) || undefined;
  if (email && !isEmail(email)) throw fail("L'adresse e-mail n'est pas complète. Exemple : nadia@exemple.fr.");
  const phone = optional(a.phone, 40);
  if (phone && !phoneKey(phone)) throw fail("Le numéro de téléphone n'est pas complet.");
  return { email, phone: phone && prettyPhone(phone) };
}

function cleaned(a: ObjectType<typeof fields>) {
  const name = clean(a.name, 120);
  if (!name) throw fail("Indiquez le nom du client.");
  const pro = a.kind === "entreprise";
  return { name, kind: a.kind, contactName: pro ? optional(a.contactName, 120) : undefined, ...checkContact(a), address: optional(a.address, 300), siret: pro ? optional(a.siret, 30) : undefined, notes: optional(a.notes, 5000) };
}

type Contact = { email?: string; phone?: string };
/** Un client au même e-mail, sinon au même téléphone. Les fiches actives passent avant les archives. */
function sameContact(clients: readonly Doc<"clients">[], a: Contact): Doc<"clients"> | undefined {
  const email = emailKey(a.email);
  const phone = phoneKey(a.phone);
  const sorted = [...clients].sort((x, y) => Number(!!x.archivedAt) - Number(!!y.archivedAt));
  return (email ? sorted.find((c) => emailKey(c.email) === email) : undefined) ?? (phone ? sorted.find((c) => phoneKey(c.phone) === phone) : undefined);
}
export const findClient = async (ctx: QueryCtx | MutationCtx, a: Contact): Promise<Doc<"clients"> | null> => (emailKey(a.email) || phoneKey(a.phone) ? (sameContact(await ctx.db.query("clients").collect(), a) ?? null) : null);

/**
 * Le client d'une demande : celui déjà lié, sinon celui qui a le même e-mail ou le même téléphone, sinon une nouvelle fiche.
 * La demande garde le lien. Une fiche retrouvée est complétée, jamais écrasée.
 */
export async function clientForRequest(ctx: MutationCtx, requestId: Id<"requests">): Promise<Id<"clients">> {
  const r = await must(ctx, requestId, "Cette demande");
  const linked = r.clientId ? await ctx.db.get(r.clientId) : null;
  if (linked) return linked._id;
  const found = await findClient(ctx, r);
  let id: Id<"clients">;
  if (found) {
    id = found._id;
    await ctx.db.patch(id, { email: found.email ?? r.email, phone: found.phone ?? r.phone, archivedAt: undefined });
  } else {
    id = await ctx.db.insert("clients", { name: r.company ?? r.name, kind: r.company ? "entreprise" : "particulier", contactName: r.company && r.company !== r.name ? r.name : undefined, email: r.email, phone: r.phone });
    await log(ctx, { kind: "client", text: `${r.company ?? r.name} ajouté aux clients`, by: "equipe", clientId: id, requestId });
  }
  await ctx.db.patch(requestId, { clientId: id });
  return id;
}

const isDue = (i: Doc<"invoices">): boolean => i.status === "prevue" || i.status === "emise";
const sum = (list: readonly { amountCents: number }[]): number => list.reduce((a, i) => a + i.amountCents, 0);
const isSold = (e: Doc<"events">): boolean => e.status === "confirme" || e.status === "termine";

export type ClientRow = {
  key: string;
  /** Une personne qui a seulement écrit n'a pas encore de fiche client : la ligne ouvre alors sa demande. */
  clientId: Id<"clients"> | null;
  requestId: Id<"requests"> | null;
  name: string;
  contactName?: string;
  kind: "particulier" | "entreprise";
  email?: string;
  phone?: string;
  event: { name: string; date: string } | null;
  requestType?: string;
  /** Total TTC des événements signés, ou de l'option en cours. */
  totalCents: number;
  dueCents: number;
  state: "client" | "option" | "prospect";
  archived: boolean;
  lastAt: number;
};

export const list = query({
  args: {},
  handler: async (ctx): Promise<ClientRow[]> => {
    const [clients, events, invoices, requests] = await Promise.all([ctx.db.query("clients").collect(), ctx.db.query("events").collect(), ctx.db.query("invoices").collect(), ctx.db.query("requests").collect()]);
    const today = todayParis();
    const by = <T extends { clientId?: Id<"clients"> }>(rows: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of rows) if (r.clientId) m.set(r.clientId, [...(m.get(r.clientId) ?? []), r]);
      return m;
    };
    const [ev, inv, req] = [by(events.filter((e) => e.kind === "evenement" && e.status !== "annule")), by(invoices), by(requests)];
    const rows: ClientRow[] = clients.map((c) => {
      const mine = (ev.get(c._id) ?? []).sort((a, b) => a.date.localeCompare(b.date));
      const sold = mine.filter(isSold);
      const asked = (req.get(c._id) ?? []).sort((a, b) => b.lastMessageAt - a.lastMessageAt)[0];
      // le prochain événement, sinon le dernier passé
      const event = mine.find((e) => e.date >= today) ?? mine.at(-1);
      return {
        key: c._id, clientId: c._id, requestId: null, name: c.name, contactName: c.contactName, kind: c.kind, email: c.email, phone: c.phone,
        event: event ? { name: event.name, date: event.date } : null, requestType: asked?.eventType,
        totalCents: (sold.length ? sold : mine).reduce((a, e) => a + e.totalCents, 0), dueCents: sum((inv.get(c._id) ?? []).filter(isDue)),
        state: sold.length ? "client" : mine.length ? "option" : "prospect", archived: c.archivedAt !== undefined, lastAt: Math.max(c._creationTime, asked?.lastMessageAt ?? 0),
      };
    });
    for (const r of requests) {
      if (r.clientId || r.archivedAt || r.status === "perdu") continue;
      rows.push({ key: r._id, clientId: null, requestId: r._id, name: r.company ?? r.name, contactName: r.company && r.company !== r.name ? r.name : undefined, kind: r.company ? "entreprise" : "particulier", email: r.email, phone: r.phone, event: null, requestType: r.eventType, totalCents: 0, dueCents: 0, state: "prospect", archived: false, lastAt: r.lastMessageAt });
    }
    return rows;
  },
});

/** Pour choisir un client dans un formulaire. Le client déjà choisi reste visible même archivé. */
export const choices = query({
  args: { keep: v.optional(v.id("clients")) },
  handler: async (ctx, { keep }) =>
    (await ctx.db.query("clients").withIndex("by_name").collect()).filter((c) => !c.archivedAt || c._id === keep).map((c) => ({ _id: c._id, name: c.name, kind: c.kind, contactName: c.contactName, email: c.email, phone: c.phone })),
});

/** `id` vient de l'adresse : un lien ancien ou abîmé rend `null`. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const clientId = ctx.db.normalizeId("clients", id);
    const client = clientId ? await ctx.db.get(clientId) : null;
    if (!client || !clientId) return null;
    const [events, quotes, invoices, requests] = await Promise.all([
      ctx.db.query("events").withIndex("by_client", (q) => q.eq("clientId", clientId)).collect(),
      ctx.db.query("quotes").withIndex("by_client", (q) => q.eq("clientId", clientId)).collect(),
      ctx.db.query("invoices").withIndex("by_client", (q) => q.eq("clientId", clientId)).collect(),
      ctx.db.query("requests").withIndex("by_client", (q) => q.eq("clientId", clientId)).collect(),
    ]);
    const sold = events.filter((e) => e.kind === "evenement" && isSold(e));
    return {
      client,
      totals: { soldCents: sold.reduce((a, e) => a + e.totalCents, 0), paidCents: sum(invoices.filter((i) => i.status === "payee")), dueCents: sum(invoices.filter(isDue)) },
      events: events.sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ _id: e._id, kind: e.kind, name: e.name, date: e.date, startTime: e.startTime, guests: e.guests, status: e.status, totalCents: e.totalCents })),
      quotes: quotes.sort((a, b) => b.createdAt - a.createdAt).map((q) => ({ _id: q._id, number: q.number, eventName: q.eventName, eventDate: q.eventDate, status: q.status, totalCents: q.totalCents })),
      invoices: invoices.filter((i) => i.status !== "annulee").sort((a, b) => a.dueOn.localeCompare(b.dueOn)).map((i) => ({ _id: i._id, number: i.number, kind: i.kind, label: i.label, status: i.status, dueOn: i.dueOn, paidOn: i.paidOn, amountCents: i.amountCents })),
      requests: requests.sort((a, b) => b.receivedAt - a.receivedAt).map((r) => ({ _id: r._id, eventType: r.eventType, eventDate: r.eventDate, status: r.status, receivedAt: r.receivedAt })),
    };
  },
});

/** Une fiche qui ressemble à celle qu'on saisit : même e-mail, même téléphone, ou même nom. */
export const similar = query({
  args: { name: v.string(), email: v.optional(v.string()), phone: v.optional(v.string()), except: v.optional(v.id("clients")) },
  handler: async (ctx, a): Promise<{ _id: Id<"clients">; name: string; why: "email" | "phone" | "name"; archived: boolean } | null> => {
    const clients = (await ctx.db.query("clients").collect()).filter((c) => c._id !== a.except);
    const same = sameContact(clients, a);
    if (same) return { _id: same._id, name: same.name, why: emailKey(a.email) && emailKey(same.email) === emailKey(a.email) ? "email" : "phone", archived: !!same.archivedAt };
    const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const name = plain(a.name);
    const twin = name.length > 2 ? clients.find((c) => plain(c.name) === name) : undefined;
    return twin ? { _id: twin._id, name: twin.name, why: "name", archived: !!twin.archivedAt } : null;
  },
});

/** `anyway` : la personne a vu le doublon et confirme. */
export const create = mutation({
  args: { ...fields, anyway: v.optional(v.boolean()) },
  handler: async (ctx, { anyway, ...a }): Promise<Id<"clients">> => {
    const doc = cleaned(a);
    const same = anyway ? null : await findClient(ctx, doc);
    if (same) throw fail(`${same.name} a déjà ces coordonnées. Ouvrez sa fiche, ou confirmez la création.`);
    const id = await ctx.db.insert("clients", doc);
    await log(ctx, { kind: "client", text: `${doc.name} ajouté aux clients`, by: "equipe", userId: ctx.user._id, clientId: id });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("clients"), ...fields },
  handler: async (ctx, { id, ...a }): Promise<null> => {
    await must(ctx, id, "Ce client");
    await ctx.db.patch(id, cleaned(a));
    return null;
  },
});

export const setNotes = mutation({
  args: { id: v.id("clients"), notes: v.string() },
  handler: async (ctx, { id, notes }): Promise<null> => {
    await must(ctx, id, "Ce client");
    await ctx.db.patch(id, { notes: optional(notes, 5000) });
    return null;
  },
});

export const setArchived = mutation({
  args: { id: v.id("clients"), archived: v.boolean() },
  handler: async (ctx, { id, archived }): Promise<null> => {
    await must(ctx, id, "Ce client");
    if (archived) {
      const open = (await ctx.db.query("events").withIndex("by_client", (q) => q.eq("clientId", id)).collect()).find((e) => e.kind === "evenement" && (e.status === "confirme" || e.status === "option"));
      if (open) throw fail(`« ${open.name} » est encore en cours. Terminez ou annulez cet événement avant d'archiver le client.`);
    }
    await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
    return null;
  },
});
