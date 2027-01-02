/** Carnet de prestataires : conditions, tarifs, missions, documents. */
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { isEmail } from "../shared/contact";
import { addDays, isDay, type Day } from "../shared/dates";
import { TRADES, VENDOR_DOC, type Label } from "../shared/labels";
import { catalogRows } from "./catalog";
import { fileView, saveFile } from "./files";
import { fail, mutation, query } from "./lib/functions";
import { clean, must, optional, todayParis } from "./model/core";
import { mailReady, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";

/** Une attestation se signale trente jours avant sa fin. */
const SOON_DAYS = 30;
const REQUIRED = ["assurance", "kbis", "contrat"] as const;
const vKind = v.union(v.literal("assurance"), v.literal("kbis"), v.literal("contrat"), v.literal("autre"));

export type DocState = "ok" | "bientot" | "expire";
export const docState = (d: Pick<Doc<"vendorDocs">, "expiresOn">, today: Day): DocState => (!d.expiresOn || d.expiresOn > addDays(today, SOON_DAYS) ? "ok" : d.expiresOn < today ? "expire" : "bientot");

/** L'état du dossier, du plus grave au moins grave. Une attestation renouvelée remplace l'ancienne. */
export function paperwork(docs: readonly Doc<"vendorDocs">[], today: Day): Label {
  const last = (kind: string) => docs.filter((d) => d.kind === kind).sort((a, b) => (b.expiresOn ?? "9999").localeCompare(a.expiresOn ?? "9999"))[0];
  const insurance = last("assurance");
  if (insurance && docState(insurance, today) === "expire") return { label: "Assurance expirée", tone: "danger" };
  if (insurance && docState(insurance, today) === "bientot") return { label: "Assurance à renouveler", tone: "warning" };
  return REQUIRED.every(last) ? { label: "À jour", tone: "success" } : { label: "À compléter", tone: "warning" };
}

const due = (o: Doc<"orders">): number => o.invoice?.cents ?? o.totalCents;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const [vendors, docs, orders, upcoming] = await Promise.all([ctx.db.query("vendors").withIndex("by_name").collect(), ctx.db.query("vendorDocs").collect(), ctx.db.query("orders").collect(), ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", today)).collect()]);
    return vendors.map((x) => {
      const mine = orders.filter((o) => o.vendorId === x._id && o.status !== "annulee");
      const next = upcoming.find((e) => e.status === "confirme" && mine.some((o) => o.eventId === e._id));
      return {
        _id: x._id, name: x.name, trade: x.trade, city: x.city, phone: x.phone, rating: x.rating, archived: !!x.archivedAt, paperwork: paperwork(docs.filter((d) => d.vendorId === x._id), today),
        next: next ? { name: next.name, date: next.date } : null, orderedCents: mine.reduce((a, o) => a + due(o), 0), toPayCents: mine.filter((o) => o.status === "facture").reduce((a, o) => a + due(o), 0),
      };
    });
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("vendors", a.id);
    const vendor = id ? await ctx.db.get(id) : null;
    if (!id || !vendor) return null;
    const today = todayParis();
    const [docs, orders, expenses, items] = await Promise.all([
      ctx.db.query("vendorDocs").withIndex("by_vendor", (q) => q.eq("vendorId", id)).collect(),
      ctx.db.query("orders").withIndex("by_vendor", (q) => q.eq("vendorId", id)).collect(),
      ctx.db.query("expenses").collect(),
      catalogRows(ctx),
    ]);
    const missions = await Promise.all(orders.map(async (o) => {
      const e = o.eventId ? await ctx.db.get(o.eventId) : null;
      return { _id: o._id, number: o.number, title: o.title, status: o.status, changed: !!o.changed, cents: due(o), neededOn: e?.date ?? o.neededOn, event: e ? { _id: e._id, name: e.name, date: e.date } : null, past: e ? e.date < today || e.status === "annule" : o.status === "payee" || o.status === "annulee" };
    }));
    const live = orders.filter((o) => o.status !== "annulee");
    return {
      vendor, mailReady: mailReady(), paperwork: paperwork(docs, today),
      docs: await Promise.all(docs.map(async (d) => ({ ...d, state: docState(d, today), file: await fileView(ctx, d.fileId) }))),
      missingDocs: REQUIRED.filter((k) => !docs.some((d) => d.kind === k)).map((kind) => ({ kind, askedAt: vendor.askedDocs?.find((x) => x.kind === kind)?.at })),
      rates: items.filter((i) => i.vendorId === id && !i.archivedAt),
      upcoming: missions.filter((m) => !m.past).sort((x, y) => (x.neededOn ?? "9999").localeCompare(y.neededOn ?? "9999")),
      past: missions.filter((m) => m.past).sort((x, y) => (y.neededOn ?? "").localeCompare(x.neededOn ?? "")),
      expenses: expenses.filter((e) => ctx.user.role === "admin" && e.vendorId === id).sort((x, y) => y.on.localeCompare(x.on)),
      openCount: live.filter((o) => o.status !== "payee").length, orderedCents: live.reduce((x, o) => x + due(o), 0), toPayCents: live.filter((o) => o.status === "facture").reduce((x, o) => x + due(o), 0),
    };
  },
});

const text = v.optional(v.string());
const fields = { name: v.string(), trade: v.string(), contactName: text, email: text, phone: text, city: text, address: text, siret: text, depositTerms: text, payTerms: text, leadTime: text, rating: v.optional(v.number()), notes: text };

function checked(a: ObjectType<typeof fields>) {
  const name = clean(a.name, 120);
  if (!name) throw fail("Donnez un nom à ce prestataire.");
  if (!(TRADES as readonly string[]).includes(a.trade)) throw fail("Choisissez un métier.");
  if (a.rating !== undefined && !(a.rating >= 0 && a.rating <= 5)) throw fail("La note va de 0 à 5.");
  return {
    name, trade: a.trade, contactName: optional(a.contactName, 120), email: emailOf(a.email), phone: optional(a.phone, 30), city: optional(a.city, 80), address: optional(a.address, 200), siret: optional(a.siret, 20),
    depositTerms: optional(a.depositTerms, 120), payTerms: optional(a.payTerms, 120), leadTime: optional(a.leadTime, 120), rating: a.rating === undefined ? undefined : Math.round(a.rating * 10) / 10, notes: optional(a.notes, 2000),
  };
}
/** Une adresse e-mail saisie, ou rien. */
export function emailOf(s: string | undefined): string | undefined {
  const email = optional(s, 200)?.toLowerCase();
  if (email && !isEmail(email)) throw fail("Cette adresse e-mail n'est pas complète.");
  return email;
}

export const create = mutation({ args: fields, handler: (ctx, a) => ctx.db.insert("vendors", checked(a)) });
export const update = mutation({
  args: { id: v.id("vendors"), ...fields },
  handler: async (ctx, { id, ...a }) => {
    await must(ctx, id, "Ce prestataire");
    await ctx.db.patch(id, checked(a));
    return id;
  },
});
export const archive = mutation({
  args: { id: v.id("vendors"), archived: v.boolean() },
  handler: async (ctx, { id, archived }) => {
    await must(ctx, id, "Ce prestataire");
    await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ documents

/** Un document reçu n'est plus à demander. */
async function received(ctx: MutationCtx, id: Id<"vendors">, kind: string): Promise<void> {
  const x = await ctx.db.get(id);
  if (x?.askedDocs?.some((d) => d.kind === kind)) await ctx.db.patch(id, { askedDocs: x.askedDocs.filter((d) => d.kind !== kind) });
}

const upload = v.optional(v.object({ storageId: v.id("_storage"), name: v.string() }));
/** Ajoute un document, ou le met à jour si `id` est donné. Un nouveau fichier remplace l'ancien. */
export const saveDoc = mutation({
  args: { id: v.optional(v.id("vendorDocs")), vendorId: v.id("vendors"), kind: vKind, label: text, expiresOn: text, upload },
  handler: async (ctx, a) => {
    await must(ctx, a.vendorId, "Ce prestataire");
    if (a.expiresOn && !isDay(a.expiresOn)) throw fail("Cette date n'est pas valable.");
    const label = optional(a.label, 120);
    if (a.kind === "autre" && !label) throw fail("Donnez un nom à ce document.");
    const had = a.id ? await must(ctx, a.id, "Ce document") : null;
    if (!had && !a.upload) throw fail("Choisissez le fichier à garder.");
    const fileId = a.upload ? await saveFile(ctx, { ...a.upload, by: "equipe" }) : had?.fileId;
    const doc = { kind: a.kind, label, expiresOn: a.expiresOn || undefined, fileId };
    if (had) await ctx.db.patch(had._id, doc);
    else await ctx.db.insert("vendorDocs", { vendorId: a.vendorId, ...doc });
    await received(ctx, a.vendorId, a.kind);
    return null;
  },
});
export const removeDoc = mutation({
  args: { id: v.id("vendorDocs") },
  handler: async (ctx, { id }) => {
    await must(ctx, id, "Ce document");
    await ctx.db.delete(id);
    return null;
  },
});

/** Le message qui réclame un document, à relire avant l'envoi. */
export const docDraft = query({
  args: { id: v.id("vendors"), kind: vKind },
  handler: async (ctx, { id, kind }) => {
    const [x, s] = await Promise.all([ctx.db.get(id), settingsOf(ctx)]);
    if (!x) return null;
    const what = { assurance: "votre attestation d'assurance responsabilité civile professionnelle, en cours de validité", kbis: "un extrait Kbis de moins de trois mois", contrat: "notre contrat signé", autre: "le document manquant" }[kind];
    return {
      to: x.email ?? "", mailReady: mailReady(), subject: `${VENDOR_DOC[kind]} à transmettre à ${s.companyName}`,
      body: `Bonjour ${x.contactName ?? x.name},\n\nPour compléter votre dossier, pouvez-vous m'envoyer ${what} ?\n\nVous pouvez répondre à ce message avec le fichier en pièce jointe.\n\nMerci d'avance,\n${s.ownerName}\n${[s.companyName, s.phone].filter(Boolean).join(", ")}`,
    };
  },
});
export const askDoc = mutation({
  args: { id: v.id("vendors"), kind: vKind, by: v.union(v.literal("email"), v.literal("main")), to: text, subject: v.string(), body: v.string() },
  handler: async (ctx, a) => {
    const x = await must(ctx, a.id, "Ce prestataire");
    if (a.by === "email") {
      const to = emailOf(a.to);
      if (!to) throw fail("Indiquez l'adresse e-mail du prestataire.");
      if (!mailReady()) throw fail("La messagerie n'est pas encore branchée. Copiez le message et envoyez-le vous-même.");
      await queueEmail(ctx, { to, toName: x.name, kind: "document", subject: clean(a.subject, 200), body: body(a.body) });
      if (!x.email) await ctx.db.patch(a.id, { email: to });
    }
    await ctx.db.patch(a.id, { askedDocs: [...(x.askedDocs ?? []).filter((d) => d.kind !== a.kind), { kind: a.kind, at: Date.now() }] });
    return null;
  },
});
/** Le texte d'un message : il ne part jamais vide. */
export function body(s: string): string {
  const t = clean(s, 8000);
  if (!t) throw fail("Le message est vide.");
  return t;
}
