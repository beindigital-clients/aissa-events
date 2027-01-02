/**
 * Modification après signature, côté équipe. Le devis signé reste valable tant que le client n'a pas accepté : l'événement, le solde et
 * les commandes ne bougent qu'à l'accord (`acceptAmendment`).
 */
import { v } from "convex/values";
import { freezeLines, includesText, linesTotal } from "../shared/catalog";
import { isDay, isTime, longDay } from "../shared/dates";
import { formatCents } from "../shared/money";
import { checkQuote, followGuests } from "../shared/quotes";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { fail, mutation, query } from "./lib/functions";
import { catalogMap, log, money, must, nextNumber, occupancy, optional, todayParis } from "./model/core";
import { acceptAmendment, amendmentChanges, hoursAfter } from "./model/engine";
import { canEmail, portalUrl, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";
import { cleanLines, guestsOf, mailWay, paperSignature, vPaper, type MailWay } from "./quotes";
import { vTerms } from "./schema";
import { greeting } from "../shared/labels";

const WHAT = "Cette modification";
type Terms = Doc<"amendments">["after"];
const termsOf = (e: Doc<"events">): Terms => ({ lines: e.lines, discountCents: e.discountCents, guests: e.guests, date: e.date, startTime: e.startTime, endTime: e.endTime, totalCents: e.totalCents });
const ofEvent = (ctx: QueryCtx | MutationCtx, eventId: Id<"events">): Promise<Doc<"amendments">[]> => ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect();

/** Tout ce que la page de modification affiche. `id` : le devis signé, ou son événement. */
export const editor = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const quoteId = ctx.db.normalizeId("quotes", a.id);
    const eventId = ctx.db.normalizeId("events", a.id);
    const quote = quoteId ? await ctx.db.get(quoteId) : eventId ? await ctx.db.get(eventId).then((e) => (e?.quoteId ? ctx.db.get(e.quoteId) : null)) : null;
    const event = quote?.eventId ? await ctx.db.get(quote.eventId) : null;
    if (!quote || !event) return null;
    const [client, all, invoices, orders, vendors] = await Promise.all([
      ctx.db.get(quote.clientId), ofEvent(ctx, event._id), ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect(), ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect(), ctx.db.query("vendors").collect(),
    ]);
    const draft = all.find((m) => m.status === "brouillon") ?? null;
    const sent = all.find((m) => m.status === "envoye") ?? null;
    const now = termsOf(event);
    // le client a annoncé un autre nombre d'invités : la proposition part de là
    const asked = event.choices.guests !== undefined && event.choices.guests !== event.guests ? event.choices.guests : null;
    return {
      quote, event: { _id: event._id, name: event.name, status: event.status, venue: event.venue, date: event.date }, client, current: now, asked,
      start: draft?.after ?? (asked ? { ...now, guests: asked, lines: followGuests(now.lines, now.guests, asked) } : now),
      draft, sent: sent ? { ...sent, changes: amendmentChanges(sent) } : null,
      past: all.filter((m) => m.status !== "brouillon" && m.status !== "envoye").sort((x, y) => y.createdAt - x.createdAt).map((m) => ({ ...m, changes: amendmentChanges(m) })),
      balance: invoices.find((i) => i.kind === "solde" && i.status === "prevue")?.amountCents ?? null, billed: invoices.some((i) => i.kind === "solde" && (i.status === "emise" || i.status === "payee")),
      orders: orders.filter((o) => o.auto && o.status !== "annulee").map((o) => ({ vendorId: o.vendorId, status: o.status, totalCents: o.totalCents, lines: o.lines })), vendors: vendors.map((x) => ({ _id: x._id, name: x.name })),
      link: portalUrl(quote.token), mail: mailWay(client),
    };
  },
});

async function checkedTerms(event: Doc<"events">, t: Terms): Promise<Terms> {
  const lines = cleanLines(t.lines);
  const discountCents = money(t.discountCents, "La remise");
  const times = isTime(t.startTime) && isTime(t.endTime) ? { startTime: t.startTime, endTime: t.endTime } : { startTime: event.startTime, endTime: event.endTime };
  return { lines, discountCents, guests: guestsOf(t.guests), date: isDay(t.date) ? t.date : event.date, ...times, totalCents: Math.max(0, linesTotal(lines) - discountCents) };
}

/** Enregistre le brouillon. Un seul par événement, toujours comparé au dossier du moment. */
export const save = mutation({
  args: { quoteId: v.id("quotes"), after: vTerms, note: v.optional(v.string()) },
  undo: false,
  handler: async (ctx, a): Promise<Id<"amendments">> => {
    const quote = await must(ctx, a.quoteId, "Ce devis");
    if (quote.status !== "signe" || !quote.eventId) throw fail("Seul un devis signé se modifie ainsi.");
    const event = await must(ctx, quote.eventId, "Cet événement");
    if (event.status !== "confirme") throw fail("Cet événement ne peut plus être modifié.");
    const before = termsOf(event);
    const after = await checkedTerms(event, a.after);
    const doc = { before, after, diffCents: after.totalCents - before.totalCents, note: optional(a.note, 2000) };
    const had = (await ofEvent(ctx, event._id)).find((m) => m.status === "brouillon");
    if (had) {
      await ctx.db.patch(had._id, doc);
      return had._id;
    }
    return ctx.db.insert("amendments", { ...doc, number: await nextNumber(ctx, "modification"), eventId: event._id, quoteId: a.quoteId, status: "brouillon", createdAt: Date.now() });
  },
});

/** Dernier contrôle avant l'envoi ou l'accord : comparée au dossier du moment, la proposition change quelque chose et reste possible. Ses formules sont alors fixées. */
async function ready(ctx: MutationCtx, draft: Doc<"amendments">): Promise<{ event: Doc<"events">; m: Doc<"amendments"> }> {
  const event = await must(ctx, draft.eventId, "Cet événement");
  if (event.status !== "confirme") throw fail("Cet événement ne peut plus être modifié.");
  const before = termsOf(event);
  const after = { ...draft.after, ...hoursAfter(event, draft), lines: freezeLines(draft.after.lines, await catalogMap(ctx), event.lines) };
  const m = { ...draft, before, after, diffCents: after.totalCents - before.totalCents };
  const changes = amendmentChanges(m);
  if (!changes.rows.length && !changes.other.length) throw fail("Rien ne change. Modifiez une quantité, une prestation ou la date.");
  const [client, s, items, busy] = await Promise.all([event.clientId ? ctx.db.get(event.clientId) : null, settingsOf(ctx), catalogMap(ctx), occupancy(ctx, { date: m.after.date, venue: event.venue, startTime: m.after.startTime, endTime: m.after.endTime, exceptEventId: event._id })]);
  const bad = checkQuote({ client, eventName: event.name, eventDate: m.after.date, startTime: m.after.startTime, endTime: m.after.endTime, guests: m.after.guests, venue: event.venue, venueAddress: event.venueAddress, lines: m.after.lines, discountCents: m.after.discountCents }, { today: todayParis(), capacity: s.capacity, busy: { confirmed: busy.confirmed.map((e) => e.name), options: [] }, items }).find((c) => c.level === "bloque");
  if (bad) throw fail(`${bad.title}. ${bad.detail ?? "Complétez la modification avant de l'envoyer."}`);
  await ctx.db.patch(m._id, { before, after, diffCents: m.diffCents });
  return { event, m };
}

export const send = mutation({
  args: { id: v.id("amendments") },
  handler: async (ctx, { id }): Promise<MailWay> => {
    const draft = await must(ctx, id, WHAT);
    if (draft.status !== "brouillon") throw fail("Cette modification est déjà partie.");
    const { event, m } = await ready(ctx, draft);
    const at = Date.now();
    for (const o of await ofEvent(ctx, event._id)) if (o.status === "envoye") await ctx.db.patch(o._id, { status: "annule", decidedAt: at });
    await ctx.db.patch(id, { status: "envoye", sentAt: at });
    const [quote, client, s] = await Promise.all([must(ctx, m.quoteId, "Ce devis"), event.clientId ? ctx.db.get(event.clientId) : null, settingsOf(ctx)]);
    if (canEmail(client)) {
      const { rows, other } = amendmentChanges(m);
      const list = [...rows.map((r) => `- ${r.name} : ${r.kind === "ajoute" ? "ajouté, " : r.kind === "retire" ? "retiré, " : ""}${r.detail}${r.includes ? `. ${includesText(r.includes)}` : ""}`), ...other.map((o) => `- ${o.label} : ${o.before} devient ${o.after}`)].join("\n");
      await queueEmail(ctx, {
        to: client.email, toName: client.name, kind: "modification", subject: `Une modification à accepter, ${event.name}`,
        body: `${greeting(client)},\n\n${m.note ?? "Voici la modification dont nous avons parlé. Le reste de votre devis ne change pas."}\n\n${list}\n\n${m.diffCents === 0 ? "Le prix ne change pas." : `Différence : ${formatCents(m.diffCents, { sign: true })}. Nouveau total : ${formatCents(m.after.totalCents)}.`}\n\nVotre devis signé reste valable tant que vous n'avez pas accepté.\n\nMerci,\n${s.ownerName}`,
        action: { label: "Voir et accepter", url: portalUrl(quote.token) }, quoteId: quote._id, eventId: event._id,
      });
    }
    await log(ctx, { kind: "modification", text: `Modification ${m.number} envoyée, ${m.diffCents === 0 ? "sans changement de prix" : formatCents(m.diffCents, { sign: true })}`, by: "equipe", userId: ctx.user._id, eventId: event._id, quoteId: quote._id, clientId: event.clientId });
    return mailWay(client);
  },
});

export const remind = mutation({
  args: { id: v.id("amendments") },
  handler: async (ctx, { id }): Promise<MailWay> => {
    const m = await must(ctx, id, WHAT);
    if (m.status !== "envoye") throw fail("Cette modification n'attend plus de réponse.");
    const event = await must(ctx, m.eventId, "Cet événement");
    const [quote, client, s] = await Promise.all([must(ctx, m.quoteId, "Ce devis"), event.clientId ? ctx.db.get(event.clientId) : null, settingsOf(ctx)]);
    if (!canEmail(client)) throw fail("Ce client n'a pas d'adresse e-mail. Copiez le lien et envoyez-le vous-même.");
    await queueEmail(ctx, { to: client.email, toName: client.name, kind: "relance", subject: `Rappel : une modification à accepter, ${event.name}`, body: `${greeting(client)},\n\nLa modification ${m.number} pour ${event.name}, le ${longDay(event.date)}, attend votre accord. Sans réponse, votre devis signé reste inchangé.\n\nMerci,\n${s.ownerName}`, action: { label: "Voir et accepter", url: portalUrl(quote.token) }, quoteId: quote._id, eventId: event._id });
    await log(ctx, { kind: "relance", text: `Relance de la modification ${m.number}`, by: "equipe", userId: ctx.user._id, eventId: event._id, clientId: event.clientId });
    return mailWay(client);
  },
});

/** L'accord du client, donné sur papier ou de vive voix puis signé. */
export const signPaper = mutation({
  args: { id: v.id("amendments"), ...vPaper },
  handler: async (ctx, { id, ...a }): Promise<null> => {
    const m = await must(ctx, id, WHAT);
    if (m.status === "brouillon") await ready(ctx, m);
    await acceptAmendment(ctx, id, await paperSignature(ctx, a, m.eventId), { by: "equipe", userId: ctx.user._id });
    return null;
  },
});

/** Retire une proposition envoyée : le client ne peut plus l'accepter. `redo` la reprend en brouillon pour la corriger. */
export const cancel = mutation({
  args: { id: v.id("amendments"), redo: v.optional(v.boolean()) },
  handler: async (ctx, { id, redo }): Promise<null> => {
    const m = await must(ctx, id, WHAT);
    if (m.status !== "envoye") throw fail("Cette modification n'attend plus de réponse.");
    await ctx.db.patch(id, { status: "annule", decidedAt: Date.now() });
    await log(ctx, { kind: "modification", text: `Modification ${m.number} retirée`, by: "equipe", userId: ctx.user._id, eventId: m.eventId, quoteId: m.quoteId });
    if (redo && !(await ofEvent(ctx, m.eventId)).some((x) => x.status === "brouillon")) await ctx.db.insert("amendments", { number: await nextNumber(ctx, "modification"), eventId: m.eventId, quoteId: m.quoteId, status: "brouillon", before: m.before, after: m.after, diffCents: m.diffCents, note: m.note, createdAt: Date.now() });
    return null;
  },
});

/** Abandonne le brouillon. */
export const remove = mutation({
  args: { id: v.id("amendments") },
  handler: async (ctx, { id }): Promise<null> => {
    const m = await must(ctx, id, WHAT);
    if (m.status !== "brouillon") throw fail("Cette modification est déjà partie : retirez-la plutôt.");
    await ctx.db.delete(id);
    return null;
  },
});
