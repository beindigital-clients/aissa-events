/**
 * Devis : liste, fiche, éditeur, envoi, relance, signature sur papier. Un devis envoyé ne se réécrit pas : sa nouvelle version porte un
 * autre numéro, et prend sa place et son lien au moment de l'envoi. Jusque-là, l'ancien reste valable.
 */
import { v, type Infer } from "convex/values";
import { freezeLines, linesTotal, stockNeeds } from "../shared/catalog";
import { addDays, isDay, isTime, longDay, type Day } from "../shared/dates";
import { owedOf } from "../shared/finances";
import { formatCents } from "../shared/money";
import { checkQuote } from "../shared/quotes";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { clientForRequest, findClient } from "./clients";
import { fileView, saveFile } from "./files";
import { newSecretToken } from "./lib/authCore";
import { fail, mutation, query, type UserMutationCtx } from "./lib/functions";
import { catalogMap, clean, log, money, must, nextNumber, occupancy, optional, todayParis } from "./model/core";
import { shortages } from "./model/dossier";
import { closeQuote, ensureOption, signQuote } from "./model/engine";
import { canEmail, mailReady, portalUrl, queueEmail } from "./model/mail";
import { companyOf, filledClauses, settingsOf } from "./model/settings";
import { vClause, vLine, vVenue } from "./schema";
import { greeting } from "../shared/labels";

const WHAT = "Ce devis";
type Quote = Doc<"quotes">;
type Line = Quote["lines"][number];

// ------------------------------------------------------------------------------------------------ lecture

/** Comment un message partira : tout seul, à la main, ou pas du tout faute d'adresse. */
export type MailWay = "email" | "manuel" | "sans_adresse";
export const mailWay = (client: Pick<Doc<"clients">, "email"> | null): MailWay => (!canEmail(client) ? "sans_adresse" : mailReady() ? "email" : "manuel");

/** État affiché : « Remplacé » et « Expiré » se calculent, ils ne s'enregistrent pas. */
export type QuoteState = Quote["status"] | "remplace" | "expire" | "evenement_annule";
const stateOf = (q: Quote, event: Doc<"events"> | null, today: Day): QuoteState =>
  q.replacedById ? "remplace" : q.status === "envoye" && q.validUntil < today ? "expire" : q.status === "signe" && event?.status === "annule" ? "evenement_annule" : q.status;

export interface QuoteRow {
  _id: Id<"quotes">;
  number: string;
  state: QuoteState;
  client: string;
  eventName: string;
  eventType: string;
  eventDate: string;
  totalCents: number;
  createdAt: number;
  sentAt?: number;
  signedAt?: number;
  remindedAt?: number;
  /** Nombre d'ouvertures par le client, et la dernière. */
  views: number;
  seenAt?: number;
  validUntil: string;
  version: boolean;
  mail: MailWay;
}

export const list = query({
  args: {},
  handler: async (ctx): Promise<QuoteRow[]> => {
    const today = todayParis();
    const quotes = await ctx.db.query("quotes").order("desc").collect();
    return Promise.all(
      quotes.map(async (q) => {
        const [client, event] = await Promise.all([ctx.db.get(q.clientId), q.eventId ? ctx.db.get(q.eventId) : null]);
        return {
          _id: q._id, number: q.number, state: stateOf(q, event, today), client: client?.name ?? "Client supprimé", eventName: q.eventName, eventType: q.eventType, eventDate: q.eventDate, totalCents: q.totalCents, createdAt: q.createdAt,
          sentAt: q.sentAt, signedAt: q.signature?.at, remindedAt: q.remindedAt, views: q.views.length, seenAt: q.views.at(-1), validUntil: q.validUntil, version: !!q.replacesId, mail: mailWay(client),
        };
      }),
    );
  },
});
/** Chiffres clés de la rubrique. */
export const totals = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const year = today.slice(0, 4);
    const [sent, due, planned, paid] = await Promise.all([
      ctx.db.query("quotes").withIndex("by_status", (q) => q.eq("status", "envoye")).collect(),
      ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "emise")).collect(),
      ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "prevue")).collect(),
      ctx.db.query("invoices").withIndex("by_paid", (q) => q.gte("paidOn", `${year}-01-01`)).collect(),
    ]);
    const sum = (l: readonly { amountCents: number }[]) => l.reduce((a, i) => a + i.amountCents, 0);
    const open = sent.filter((q) => q.validUntil >= today);
    const late = due.filter((i) => i.dueOn < today).map((i) => ({ amountCents: owedOf(i, due) })).filter((i) => i.amountCents > 0);
    const got = paid.filter((i) => i.status === "payee");
    return {
      toSign: { cents: open.reduce((a, q) => a + q.totalCents, 0), n: open.length },
      toCollect: { cents: sum(due) + sum(planned), n: due.filter((i) => i.kind !== "avoir").length + planned.length },
      late: { cents: sum(late), n: late.length },
      /** L'encaissé de l'année relève des finances : réservé à l'administration. */
      collected: ctx.user.role === "admin" ? { cents: sum(got), year: Number(year) } : null,
    };
  },
});

/** La fiche d'un devis. `id` vient de l'adresse : un lien ancien rend `null`. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("quotes", a.id);
    const quote = id ? await ctx.db.get(id) : null;
    if (!id || !quote) return null;
    const [items, client, event, replaces, replacedBy, emails] = await Promise.all([
      catalogMap(ctx),
      ctx.db.get(quote.clientId), quote.eventId ? ctx.db.get(quote.eventId) : null, quote.replacesId ? ctx.db.get(quote.replacesId) : null, quote.replacedById ? ctx.db.get(quote.replacedById) : null,
      ctx.db.query("emails").withIndex("by_quote", (q) => q.eq("quoteId", id)).collect(),
    ]);
    const [invoices, amendments, draftVersion] = await Promise.all([
      quote.status === "signe" && quote.eventId ? ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", quote.eventId!)).collect() : [],
      quote.status === "signe" && quote.eventId ? ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", quote.eventId!)).collect() : [],
      draftOf(ctx, quote),
    ]);
    // une fois le devis signé ou clos, l'invitation à le signer n'a plus lieu d'être ; seule compte la modification en attente
    const asked = amendments.find((m) => m.status === "envoye")?.sentAt ?? Infinity;
    const useful = (m: Doc<"emails">) => quote.status === "envoye" || (m.kind !== "devis" && m.kind !== "relance") || m.createdAt >= asked;
    const short = (q: Quote | null) => (q ? { _id: q._id, number: q.number } : null);
    return {
      // un brouillon montre déjà ce que le client lira
      quote: { ...quote, lines: freezeLines(quote.lines, items, quote.lines) }, client, state: stateOf(quote, event, todayParis()), event: event ? { _id: event._id, name: event.name, status: event.status, date: event.date, totalCents: event.totalCents } : null,
      replaces: short(replaces), replacedBy: short(replacedBy), draftVersion: short(draftVersion), paper: await fileView(ctx, quote.signature?.fileId), link: portalUrl(quote.token), mail: mailWay(client), company: quote.company,
      unsent: emails.filter((m) => (m.status === "manuel" || m.status === "echec") && m.kind !== "alerte" && useful(m)).sort((x, y) => y.createdAt - x.createdAt)[0] ?? null,
      invoices: invoices.sort((x, y) => x._creationTime - y._creationTime).map((i) => ({ _id: i._id, number: i.number, kind: i.kind, label: i.label, status: i.status, amountCents: i.amountCents, dueOn: i.dueOn, paidOn: i.paidOn })),
      amendments: amendments.sort((x, y) => x.createdAt - y.createdAt).map((m) => ({ _id: m._id, number: m.number, status: m.status, diffCents: m.diffCents, createdAt: m.createdAt })),
    };
  },
});
/** La version en préparation d'un devis déjà envoyé, s'il y en a une. */
const draftOf = async (ctx: QueryCtx, q: Quote): Promise<Quote | null> => (q.status === "signe" || q.replacedById ? null : ((await ctx.db.query("quotes").withIndex("by_client", (x) => x.eq("clientId", q.clientId)).collect()).find((x) => x.replacesId === q._id && x.status === "brouillon") ?? null));

// ------------------------------------------------------------------------------------------------ éditeur

/** Réglages dont l'éditeur a besoin. Les articles du contrat gardent leurs champs à remplir. */
export const setup = query({
  args: {},
  handler: async (ctx) => {
    const s = await settingsOf(ctx);
    return { company: companyOf(s), vatMode: s.vatMode, vatRateBp: s.vatRateBp, depositPct: s.depositPct, balanceDays: s.balanceDays, quoteValidityDays: s.quoteValidityDays, cautionCents: s.cautionCents, extraHourCents: s.extraHourCents, capacity: s.capacity, clauses: s.clauses };
  },
});

export const vDraft = v.object({
  clientId: v.optional(v.id("clients")), eventName: v.string(), eventType: v.string(), eventDate: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), guests: v.number(), venue: vVenue, venueAddress: v.optional(v.string()),
  lines: v.array(vLine), discountCents: v.number(), vatMode: v.union(v.literal("assujetti"), v.literal("franchise")), depositPct: v.number(), balanceDays: v.number(), cautionCents: v.number(), message: v.optional(v.string()), validUntil: v.string(), clauses: v.array(vClause),
});
export type Draft = Infer<typeof vDraft>;
const draftFrom = (q: Quote): Draft => ({
  clientId: q.clientId, eventName: q.eventName, eventType: q.eventType, eventDate: q.eventDate, startTime: q.startTime, endTime: q.endTime, guests: q.guests, venue: q.venue, venueAddress: q.venueAddress,
  lines: q.lines, discountCents: q.discountCents, vatMode: q.vatMode, depositPct: q.depositPct, balanceDays: q.balanceDays, cautionCents: q.cautionCents, message: q.message, validUntil: q.validUntil, clauses: q.clauses,
});

export const editor = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("quotes", a.id);
    const q = id ? await ctx.db.get(id) : null;
    if (!q) return null;
    const replaces = q.replacesId ? await ctx.db.get(q.replacesId) : null;
    return { _id: q._id, number: q.number, status: q.status, token: q.token, updatedAt: q.updatedAt, eventId: q.eventId ?? replaces?.eventId, draft: draftFrom(q), replaces: replaces ? { _id: replaces._id, number: replaces.number, status: replaces.status } : null };
  },
});

/** De quoi commencer un devis depuis un client, une demande ou un devis existant. */
export const prefill = query({
  args: { client: v.optional(v.string()), demande: v.optional(v.string()), copie: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const clientId = a.client ? ctx.db.normalizeId("clients", a.client) : null;
    const requestId = a.demande ? ctx.db.normalizeId("requests", a.demande) : null;
    const copyId = a.copie ? ctx.db.normalizeId("quotes", a.copie) : null;
    const [client, request, copy] = await Promise.all([clientId ? ctx.db.get(clientId) : null, requestId ? ctx.db.get(requestId) : null, copyId ? ctx.db.get(copyId) : null]);
    const today = todayParis();
    const draft: Partial<Draft> = {};
    if (copy) {
      const { validUntil, ...rest } = draftFrom(copy);
      void validUntil;
      const owner = await ctx.db.get(copy.clientId);
      Object.assign(draft, rest, { eventDate: copy.eventDate >= today ? copy.eventDate : "", clientId: owner && !owner.archivedAt ? copy.clientId : undefined });
    }
    if (client) draft.clientId = client._id;
    let prospect: { name: string; email?: string } | null = null;
    let existing: Id<"quotes"> | null = null;
    if (request) {
      const known = request.clientId ? await ctx.db.get(request.clientId) : await findClient(ctx, request);
      if (known) draft.clientId = known._id;
      else prospect = { name: request.company ?? request.name, email: request.email };
      const first = request.name.split(" ")[0];
      Object.assign(draft, { eventType: request.eventType, eventName: request.company ? `${request.eventType} ${request.company}` : `${request.eventType} de ${first}`, eventDate: request.eventDate && request.eventDate >= today ? request.eventDate : "", guests: request.guests ?? 0 });
      const had = request.quoteId ? await ctx.db.get(request.quoteId) : null;
      if (had?.status === "brouillon") existing = had._id;
    }
    return { draft, prospect, existing, request: request ? { _id: request._id, name: request.name, wish: request.wish, details: request.details } : null, missing: (!!a.client && !client) || (!!a.demande && !request) || (!!a.copie && !copy) };
  },
});

/** Ce qui occupe déjà la date, et le matériel qui manquerait ce jour-là avec ces prestations. */
export const availability = query({
  args: { date: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), venue: vVenue, lines: v.array(v.object({ itemId: v.optional(v.id("catalogItems")), qty: v.number() })), except: v.optional(v.id("events")) },
  handler: async (ctx, a) => {
    if (!isDay(a.date)) return null;
    const times = isTime(a.startTime) && isTime(a.endTime) ? { startTime: a.startTime, endTime: a.endTime } : {};
    const { confirmed, options } = await occupancy(ctx, { date: a.date, venue: a.venue, ...times, exceptEventId: a.except });
    const [sameDay, stock, rentals, items] = await Promise.all([ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", a.date)).collect(), ctx.db.query("stockItems").collect(), ctx.db.query("orders").collect(), catalogMap(ctx)]);
    const own = sameDay.find((e) => e._id === a.except);
    // un événement signé garde la composition de ses formules
    const signed = own?.status === "confirme" ? own.lines : [];
    const lines = a.lines.map((l, i) => ({ ...l, key: String(i), name: "", priceCents: 0, frozen: l.itemId ? signed.find((x) => x.itemId === l.itemId)?.frozen : undefined }));
    const trial = { ...own, _id: own?._id ?? "essai", kind: "evenement", status: "confirme", date: a.date, lines } as unknown as Doc<"events">;
    const all = shortages([trial, ...sameDay.filter((e) => e._id !== a.except)], stock, rentals.filter((o) => o.rental), items);
    const mine = new Set(stockNeeds(lines, items).keys());
    return { confirmed: confirmed.map((e) => e.name), options: options.map((e) => e.name), shortages: all.filter((s) => mine.has(s.stockItemId)).map((s) => ({ name: s.name, needed: s.needed, available: s.available })) };
  },
});

/** Lignes venues de l'écran : noms bornés, montants vérifiés, une clé unique par ligne. */
export function cleanLines(lines: readonly Line[]): Line[] {
  if (lines.length > 100) throw fail("Un devis contient au plus 100 lignes.");
  const keys = new Set<string>();
  return lines.map((l) => {
    const key = clean(l.key, 40);
    if (!key || keys.has(key)) throw fail("Deux lignes se confondent. Rechargez la page.");
    keys.add(key);
    if (!Number.isFinite(l.qty) || l.qty < 0 || l.qty > 100_000) throw fail("Une quantité n'est pas valable.");
    return { key, itemId: l.itemId, name: clean(l.name, 160), description: optional(l.description, 1000), unit: optional(l.unit, 40), qty: Math.round(l.qty * 100) / 100, priceCents: money(l.priceCents, "Un prix"), costCents: l.itemId || l.costCents === undefined ? undefined : money(l.costCents, "Un coût"), vendorId: l.itemId ? undefined : l.vendorId };
  });
}
const whole = (n: number, max: number, message: string): number => {
  if (!Number.isInteger(n) || n < 0 || n > max) throw fail(message);
  return n;
};
export const guestsOf = (n: number): number => whole(n, 5000, "Le nombre d'invités n'est pas valable.");

/** Contrôle et range ce que l'éditeur envoie. Un brouillon peut être incomplet ; il ne peut pas être faux. */
async function checkedDraft(ctx: MutationCtx, d: Draft) {
  const s = await settingsOf(ctx);
  const lines = cleanLines(d.lines);
  const discountCents = money(d.discountCents, "La remise");
  const depositPct = whole(d.depositPct, 100, "L'acompte est un pourcentage entre 0 et 100.");
  const balanceDays = whole(d.balanceDays, 365, "Le délai du solde est un nombre de jours entre 0 et 365.");
  const cautionCents = money(d.cautionCents, "La caution");
  // les articles fixes viennent toujours des réglages : l'écran ne peut pas les changer
  const fixed = new Map(filledClauses(s, { balanceDays, cautionCents }).filter((c) => c.fixed).map((c) => [c.key, c]));
  const typed = d.clauses.filter((c) => !fixed.has(c.key) && !c.fixed).slice(0, 30).map((c) => ({ key: clean(c.key, 40), title: clean(c.title, 120), body: clean(c.body, 5000), fixed: false })).filter((c) => c.title || c.body);
  const order = d.clauses.flatMap((c) => fixed.get(c.key) ?? typed.find((t) => t.key === c.key) ?? []);
  const clauses = [...[...fixed.values()].filter((c) => !order.includes(c)), ...order];
  return {
    eventName: clean(d.eventName, 120), eventType: clean(d.eventType, 60) || "Autre", eventDate: isDay(d.eventDate) ? d.eventDate : "", startTime: isTime(d.startTime) ? d.startTime : undefined, endTime: isTime(d.endTime) ? d.endTime : undefined,
    guests: guestsOf(d.guests), venue: d.venue, venueAddress: d.venue === "exterieur" ? optional(d.venueAddress, 300) : undefined,
    lines, discountCents, totalCents: Math.max(0, linesTotal(lines) - discountCents), vatMode: d.vatMode, vatRateBp: s.vatRateBp, depositPct, balanceDays, cautionCents, message: optional(d.message, 3000), validUntil: isDay(d.validUntil) ? d.validUntil : "", clauses, company: companyOf(s),
  };
}

/**
 * Enregistre le brouillon, et le crée au premier passage. `base` : date de la version que l'écran connaît ; un autre onglet qui a
 * écrit entre-temps n'est pas écrasé. Pas de retour arrière ici : chaque frappe en créerait un.
 */
export const save = mutation({
  args: { id: v.optional(v.id("quotes")), requestId: v.optional(v.id("requests")), base: v.optional(v.number()), draft: vDraft },
  undo: false,
  handler: async (ctx, a): Promise<{ id: Id<"quotes">; number: string; updatedAt: number; clientId: Id<"clients"> }> => {
    const old = a.id ? await must(ctx, a.id, "Ce brouillon") : null;
    if (old && old.status !== "brouillon") throw fail("Ce devis est déjà parti. Ouvrez-le pour préparer une nouvelle version.");
    if (old && a.base !== undefined && old.updatedAt !== a.base) throw fail("Ce brouillon a été modifié ailleurs. Rechargez la page pour voir la dernière version.");
    const doc = await checkedDraft(ctx, a.draft);
    const clientId = a.draft.clientId ?? old?.clientId ?? (a.requestId ? await clientForRequest(ctx, a.requestId) : null);
    if (!clientId) throw fail("Choisissez d'abord le client.");
    await must(ctx, clientId, "Ce client");
    const updatedAt = Math.max(Date.now(), (old?.updatedAt ?? 0) + 1);
    if (old) {
      await ctx.db.patch(old._id, { ...doc, clientId, updatedAt });
      return { id: old._id, number: old.number, updatedAt, clientId };
    }
    const number = await nextNumber(ctx, "devis");
    const id = await ctx.db.insert("quotes", { ...doc, number, status: "brouillon", clientId, requestId: a.requestId, token: newSecretToken(), createdAt: updatedAt, updatedAt, views: [] });
    if (a.requestId) {
      const r = await ctx.db.get(a.requestId);
      if (r) await ctx.db.patch(r._id, { quoteId: id, clientId });
    }
    return { id, number, updatedAt, clientId };
  },
});

// ------------------------------------------------------------------------------------------------ envoi

/** Refuse un devis incomplet, avec la première raison affichée à l'écran. */
async function assertReady(ctx: MutationCtx, q: Quote, paper = false): Promise<void> {
  const today = todayParis();
  const replaced = q.replacesId ? await ctx.db.get(q.replacesId) : null;
  const [client, s, items, busy] = await Promise.all([ctx.db.get(q.clientId), settingsOf(ctx), catalogMap(ctx), occupancy(ctx, { date: q.eventDate, venue: q.venue, startTime: q.startTime, endTime: q.endTime, exceptEventId: q.eventId ?? replaced?.eventId })]);
  const bad = checkQuote({ ...q, client, validUntil: paper ? undefined : q.validUntil }, { today, capacity: s.capacity, busy: { confirmed: busy.confirmed.map((e) => e.name), options: [] }, items }).find((c) => c.level === "bloque");
  if (bad) throw fail(`${bad.title}. ${bad.detail ?? "Complétez le devis avant de l'envoyer."}`);
}

/** La nouvelle version prend la place de l'ancienne : même lien pour le client, même événement dans le calendrier. */
async function takePlace(ctx: MutationCtx, q: Quote): Promise<Quote> {
  const old = q.replacesId ? await ctx.db.get(q.replacesId) : null;
  if (!old || old.replacedById) return q;
  if (old.status === "signe") throw fail(`Le client vient de signer le devis ${old.number}. Supprimez ce brouillon, puis préparez une modification depuis le devis signé.`);
  const token = newSecretToken();
  await ctx.db.patch(old._id, { status: "annule", replacedById: q._id, token, eventId: undefined, updatedAt: Date.now() });
  await ctx.db.patch(q._id, { token: old.token, eventId: old.eventId, requestId: q.requestId ?? old.requestId });
  return { ...q, token: old.token, eventId: old.eventId, requestId: q.requestId ?? old.requestId };
}

const hello = (c: Doc<"clients"> | null): string => `${greeting(c)},`;

export const send = mutation({
  args: { id: v.id("quotes") },
  handler: async (ctx, { id }): Promise<MailWay> => {
    const draft = await must(ctx, id, WHAT);
    if (draft.status !== "brouillon") throw fail("Ce devis est déjà parti.");
    await assertReady(ctx, draft);
    const placed = await takePlace(ctx, draft);
    // ce que comprend chaque formule est fixé ici : le catalogue peut changer ensuite, pas ce que le client lit et signe
    const q = { ...placed, lines: freezeLines(placed.lines, await catalogMap(ctx)) };
    const s = await settingsOf(ctx);
    const at = Date.now();
    await ctx.db.patch(id, { status: "envoye", lines: q.lines, sentAt: at, updatedAt: at, company: companyOf(s), views: [] });
    const eventId = await ensureOption(ctx, q);
    const client = await ctx.db.get(q.clientId);
    const way = mailWay(client);
    const fresh = !draft.replacesId;
    const text = `${hello(client)}\n\n${fresh ? "Voici votre devis" : "Voici la nouvelle version de votre devis"} pour ${q.eventName}, le ${longDay(q.eventDate)} : ${formatCents(q.totalCents)}${q.vatMode === "assujetti" ? " TTC" : ""}.\n\nVous pouvez le lire et le signer en ligne, avec le contrat, jusqu'au ${longDay(q.validUntil)}.\n\nJe reste disponible pour toute question,\n${s.ownerName}`;
    const emailId = canEmail(client)
      ? await queueEmail(ctx, { to: client.email, toName: client.name, kind: "devis", subject: `Votre devis ${q.number}, ${q.eventName}`, body: text, action: { label: "Lire et signer mon devis", url: portalUrl(q.token) }, quoteId: id, eventId, requestId: q.requestId })
      : undefined;
    const request = q.requestId ? await ctx.db.get(q.requestId) : null;
    if (request) {
      await ctx.db.patch(request._id, { status: request.status === "gagne" ? "gagne" : "devis", quoteId: id, clientId: q.clientId, eventId, lastMessageAt: at });
      await ctx.db.insert("requestMessages", { requestId: request._id, from: "agence", channel: emailId ? "email" : "note", body: emailId ? text : `Devis ${q.number} prêt, lien à transmettre au client.`, at, emailId, userId: ctx.user._id });
    }
    await log(ctx, { kind: "devis", text: `Devis ${q.number} envoyé, ${formatCents(q.totalCents)}`, by: "equipe", userId: ctx.user._id, quoteId: id, clientId: q.clientId, eventId, requestId: q.requestId });
    return way;
  },
});

export const remind = mutation({
  args: { id: v.id("quotes") },
  handler: async (ctx, { id }): Promise<MailWay> => {
    const q = await must(ctx, id, WHAT);
    if (q.status !== "envoye") throw fail("Ce devis n'attend plus de signature.");
    if (q.validUntil < todayParis()) throw fail("Ce devis n'est plus valable. Préparez une nouvelle version.");
    const [client, s] = await Promise.all([ctx.db.get(q.clientId), settingsOf(ctx)]);
    if (!canEmail(client)) throw fail("Ce client n'a pas d'adresse e-mail. Copiez le lien et envoyez-le vous-même.");
    await queueEmail(ctx, {
      to: client.email, toName: client.name, kind: "relance", subject: `Votre devis ${q.number}, ${q.eventName}`,
      body: `${hello(client)}\n\nAvez-vous pu lire votre devis pour ${q.eventName}, le ${longDay(q.eventDate)} ? La date reste en option tant qu'il n'est pas signé.\n\nIl est valable jusqu'au ${longDay(q.validUntil)}. Si une prestation ne convient pas, dites-le-moi : je l'adapte avec vous.\n\nBien à vous,\n${s.ownerName}`,
      action: { label: "Lire et signer mon devis", url: portalUrl(q.token) }, quoteId: id, eventId: q.eventId, requestId: q.requestId,
    });
    await ctx.db.patch(id, { remindedAt: Date.now() });
    await log(ctx, { kind: "relance", text: `Relance du devis ${q.number}`, by: "equipe", userId: ctx.user._id, quoteId: id, clientId: q.clientId, eventId: q.eventId, requestId: q.requestId });
    return mailWay(client);
  },
});

/** Instant d'une signature sur papier : midi à Paris, le jour indiqué ; aujourd'hui, maintenant. */
export function paperMoment(day: string): number {
  if (!isDay(day)) throw fail("Indiquez la date de signature.");
  if (day > todayParis()) throw fail("La date de signature est dans le futur.");
  return day === todayParis() ? Date.now() : Date.parse(`${day}T11:00:00Z`);
}
/** Document papier numérisé, facultatif. */
export const vPaper = { name: v.string(), day: v.string(), storageId: v.optional(v.id("_storage")), fileName: v.optional(v.string()) };
export async function paperSignature(ctx: UserMutationCtx, a: { name: string; day: string; storageId?: Id<"_storage">; fileName?: string }, eventId?: Id<"events">) {
  const name = clean(a.name, 120);
  if (!name) throw fail("Indiquez le nom de la personne qui a signé.");
  const at = paperMoment(a.day);
  return { name, way: "papier" as const, at, fileId: a.storageId ? await saveFile(ctx, { storageId: a.storageId, name: a.fileName ?? "Document signé", by: "equipe", eventId }) : undefined };
}

export const signPaper = mutation({
  args: { id: v.id("quotes"), ...vPaper },
  handler: async (ctx, { id, ...a }): Promise<Id<"events">> => {
    let q = await must(ctx, id, WHAT);
    if (q.status === "brouillon") {
      await assertReady(ctx, q, true);
      q = await takePlace(ctx, q);
      await ctx.db.patch(id, { company: companyOf(await settingsOf(ctx)), validUntil: q.validUntil || todayParis() });
    }
    const sig = await paperSignature(ctx, a);
    const eventId = await signQuote(ctx, id, sig, { by: "equipe", userId: ctx.user._id });
    if (sig.fileId) await ctx.db.patch(sig.fileId, { eventId });
    return eventId;
  },
});

/** Prépare une nouvelle version d'un devis envoyé, refusé ou annulé. Rend le brouillon déjà commencé s'il existe. */
export const newVersion = mutation({
  args: { id: v.id("quotes") },
  undo: false,
  handler: async (ctx, { id }): Promise<Id<"quotes">> => {
    const q = await must(ctx, id, WHAT);
    if (q.status === "brouillon") return id;
    if (q.status === "signe") throw fail("Ce devis est signé : préparez une modification.");
    if (q.replacedById) throw fail("Ce devis a déjà été remplacé. Ouvrez la dernière version.");
    const had = await draftOf(ctx, q);
    if (had) return had._id;
    const s = await settingsOf(ctx);
    const now = Date.now();
    const soon = addDays(todayParis(), s.quoteValidityDays);
    return ctx.db.insert("quotes", { ...draftFrom(q), ...(await checkedDraft(ctx, { ...draftFrom(q), validUntil: q.validUntil > soon ? q.validUntil : soon })), clientId: q.clientId, requestId: q.requestId, number: await nextNumber(ctx, "devis"), status: "brouillon", token: newSecretToken(), createdAt: now, updatedAt: now, views: [], replacesId: id });
  },
});

const close = (as: "refuse" | "annule") =>
  mutation({
    args: { id: v.id("quotes"), reason: v.optional(v.string()) },
    handler: async (ctx, { id, reason }): Promise<null> => {
      await closeQuote(ctx, id, as, optional(reason, 500), { by: "equipe", userId: ctx.user._id });
      return null;
    },
  });
export const refuse = close("refuse");
export const cancel = close("annule");

/** Seul un brouillon s'efface : le client ne l'a jamais vu. */
export const remove = mutation({
  args: { id: v.id("quotes") },
  handler: async (ctx, { id }): Promise<null> => {
    const q = await must(ctx, id, "Ce brouillon");
    if (q.status !== "brouillon") throw fail("Ce devis est déjà parti : il se refuse ou s'annule, il ne s'efface pas.");
    const request = q.requestId ? await ctx.db.get(q.requestId) : null;
    if (request?.quoteId === id) await ctx.db.patch(request._id, { quoteId: q.replacesId });
    await ctx.db.delete(id);
    return null;
  },
});
