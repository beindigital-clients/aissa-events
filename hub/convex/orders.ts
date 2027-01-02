/**
 * Commandes aux prestataires : à envoyer, envoyée, confirmée, facture reçue, payée. Le montant facturé, une fois connu, remplace le
 * montant commandé dans la marge réelle de l'événement (`model/dossier.ts`).
 */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { addDays, frenchTime, isDay, longDay } from "../shared/dates";
import { formatCents, formatQty } from "../shared/money";
import { fileView, saveFile } from "./files";
import { fail, mutation, query, type UserMutationCtx } from "./lib/functions";
import { clean, log, money, must, nextNumber, optional, todayParis } from "./model/core";
import { mailReady, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";
import { body, emailOf } from "./vendors";
import { vPayMethod } from "./schema";

const WHAT = "Cette commande";
type Order = Doc<"orders">;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const [orders, vendors, events] = await Promise.all([ctx.db.query("orders").collect(), ctx.db.query("vendors").collect(), ctx.db.query("events").collect()]);
    const vendor = new Map(vendors.map((x) => [x._id, x.name]));
    const event = new Map(events.map((e) => [e._id, e]));
    return orders.map((o) => {
      const e = o.eventId ? event.get(o.eventId) : undefined;
      return { ...o, vendorName: vendor.get(o.vendorId) ?? "Prestataire supprimé", event: e ? { _id: e._id, name: e.name, date: e.date } : null, dueCents: o.invoice?.cents ?? o.totalCents };
    }).sort((a, b) => (a.neededOn ?? "9999").localeCompare(b.neededOn ?? "9999") || a.number.localeCompare(b.number));
  },
});

/** Ce que le formulaire propose : prestataires actifs et événements récents ou à venir. */
export const choices = query({
  args: {},
  handler: async (ctx) => {
    const [vendors, events] = await Promise.all([ctx.db.query("vendors").withIndex("by_name").collect(), ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", addDays(todayParis(), -90))).collect()]);
    return {
      vendors: vendors.filter((x) => !x.archivedAt).map((x) => ({ _id: x._id, name: x.name, trade: x.trade })),
      events: events.filter((e) => e.kind === "evenement" && e.status !== "annule").map((e) => ({ _id: e._id, name: e.name, date: e.date })),
    };
  },
});

/** Échéance proposée d'après les conditions du prestataire : « 30 jours », « Le soir même ». */
export const suggestedDue = (terms: string | undefined, neededOn: string | undefined, today: string): string => {
  const days = /(\d{1,3})\s*jour/i.exec(terms ?? "")?.[1];
  if (days) return addDays(today, Number(days));
  return /soir|livraison|jour même|place/i.test(terms ?? "") && neededOn && neededOn > today ? neededOn : today;
};

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("orders", a.id);
    const order = id ? await ctx.db.get(id) : null;
    if (!order) return null;
    const [vendor, event, file, mails] = await Promise.all([
      ctx.db.get(order.vendorId), order.eventId ? ctx.db.get(order.eventId) : null, fileView(ctx, order.invoice?.fileId),
      ctx.db.query("emails").withIndex("by_event", (q) => q.eq("eventId", order.eventId)).collect(),
    ]);
    const mail = mails.filter((m) => m.orderId === order._id).at(-1);
    return {
      order, vendor, event: event ? { _id: event._id, name: event.name, date: event.date, status: event.status } : null, file,
      mail: mail ? { _id: mail._id, status: mail.status, to: mail.to, error: mail.error, body: mail.body } : null,
      suggestedDue: suggestedDue(vendor?.payTerms, order.neededOn, todayParis()),
    };
  },
});

// ------------------------------------------------------------------------------------------------ saisie

const vLines = v.array(v.object({ name: v.string(), qty: v.number(), unitCents: v.number() }));
const fields = { vendorId: v.id("vendors"), eventId: v.optional(v.id("events")), lines: vLines, neededOn: v.optional(v.string()), note: v.optional(v.string()) };
const totalOf = (lines: Order["lines"]): number => lines.reduce((a, l) => a + Math.round(l.qty * l.unitCents), 0);
const titleOf = (lines: Order["lines"]): string => lines.map((l) => (l.qty > 1 ? `${l.name} × ${formatQty(l.qty)}` : l.name)).join(", ").slice(0, 160);

async function checked(ctx: MutationCtx, a: { vendorId: Id<"vendors">; eventId?: Id<"events">; lines: Order["lines"]; neededOn?: string; note?: string }) {
  await must(ctx, a.vendorId, "Ce prestataire");
  const event = a.eventId ? await must(ctx, a.eventId, "Cet événement") : null;
  if (a.neededOn && !isDay(a.neededOn)) throw fail("La date n'est pas valable.");
  if (!a.lines.length) throw fail("Ajoutez au moins une ligne à cette commande.");
  const lines = a.lines.map((l) => {
    const name = clean(l.name, 160);
    if (!name) throw fail("Chaque ligne doit dire ce que vous commandez.");
    if (!(l.qty > 0 && l.qty <= 100_000)) throw fail(`Indiquez une quantité pour « ${name} ».`);
    return { name, qty: l.qty, unitCents: money(l.unitCents, `Le prix de « ${name} »`) };
  });
  return { vendorId: a.vendorId, eventId: a.eventId, lines, totalCents: money(totalOf(lines), "Le total"), title: titleOf(lines), neededOn: a.neededOn || event?.date, note: optional(a.note, 2000) };
}

export const create = mutation({
  args: fields,
  handler: async (ctx, a) => {
    const doc = await checked(ctx, a);
    return ctx.db.insert("orders", { ...doc, number: await nextNumber(ctx, "commande"), status: "a_envoyer", auto: false });
  },
});

/** Change une commande pas encore facturée. Si le prestataire l'a déjà reçue, elle repart « à envoyer » : il doit être prévenu. */
export const update = mutation({
  args: { id: v.id("orders"), ...fields },
  handler: async (ctx, { id, ...a }) => {
    const o = await must(ctx, id, WHAT);
    if (!isOpen(o)) throw fail("Cette commande ne peut plus être modifiée.");
    const doc = await checked(ctx, a);
    const same = JSON.stringify([o.vendorId, o.eventId, o.lines, o.neededOn, o.note]) === JSON.stringify([doc.vendorId, doc.eventId, doc.lines, doc.neededOn, doc.note]);
    if (same) return id;
    const told = o.status !== "a_envoyer";
    await ctx.db.patch(id, { ...doc, ...(o.rental ? { rental: { ...o.rental, qty: Math.ceil(doc.lines[0].qty) } } : {}), status: "a_envoyer", changed: told || o.changed || undefined, sentAt: undefined, confirmedAt: undefined });
    return id;
  },
});
const isOpen = (o: Order): boolean => o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee";

// ------------------------------------------------------------------------------------------------ envoi

/** Le bon de commande, ou l'annonce d'une annulation, à relire avant l'envoi. */
export const draft = query({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const o = await ctx.db.get(id);
    if (!o) return null;
    const [x, e, s] = await Promise.all([ctx.db.get(o.vendorId), o.eventId ? ctx.db.get(o.eventId) : null, settingsOf(ctx)]);
    const day = o.neededOn ? longDay(o.neededOn) : "";
    const about = [e ? `pour «\u00a0${e.name}\u00a0»` : "", day ? `le ${day}` : ""].filter(Boolean).join(", ");
    const sign = `${s.ownerName}\n${[s.companyName, s.phone].filter(Boolean).join(", ")}`;
    const hello = `Bonjour ${x?.contactName ?? x?.name ?? ""},`;
    const base = { to: x?.email ?? "", mailReady: mailReady() };
    if (o.status === "annulee") return { ...base, subject: `Annulation de la commande ${o.number}`, body: `${hello}\n\nJe dois annuler ma commande ${o.number}${about ? ` ${about}` : ""}.\n\nPouvez-vous me confirmer que vous en avez pris note ?\n\nMerci de votre compréhension,\n${sign}` };
    const place = e ? (e.venue === "espace" ? `Espace Events, ${s.address}, ${s.postalCode} ${s.city}` : (e.venueAddress ?? "")) : "";
    const facts = [place ? `Lieu : ${place}` : "", e?.startTime && e.endTime ? `Horaires de l'événement : ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : "", e?.guests ? `Invités : ${e.guests}` : ""].filter(Boolean).join("\n");
    const lines = o.lines.map((l) => `- ${formatQty(l.qty)} × ${l.name}${l.unitCents ? `, ${formatCents(l.unitCents)} HT l'unité` : ""}`).join("\n");
    return {
      ...base, subject: o.changed ? `Commande ${o.number} modifiée${day ? `, ${day}` : ""}` : `Commande ${o.number}${day ? `, ${day}` : ""}`,
      body: [hello, o.changed ? `Ma commande ${o.number}${about ? ` ${about}` : ""} a changé. Cette version remplace la précédente.` : `Voici ma commande ${o.number}${about ? ` ${about}` : ""}.`, lines, o.totalCents ? `Total : ${formatCents(o.totalCents)} HT` : "", facts, o.note ?? "", "Merci de me confirmer votre accord en répondant à ce message.", sign].filter(Boolean).join("\n\n"),
    };
  },
});

/** Envoie le message par e-mail, ou note qu'il est parti autrement (téléphone, WhatsApp). */
export const send = mutation({
  args: { id: v.id("orders"), by: v.union(v.literal("email"), v.literal("main")), to: v.optional(v.string()), subject: v.string(), body: v.string() },
  handler: async (ctx, a) => {
    const o = await must(ctx, a.id, WHAT);
    const cancelling = o.status === "annulee" && !!o.changed;
    if (o.status !== "a_envoyer" && !cancelling) throw fail("Cette commande est déjà envoyée.");
    const x = await must(ctx, o.vendorId, "Ce prestataire");
    if (a.by === "email") {
      const to = emailOf(a.to);
      if (!to) throw fail("Indiquez l'adresse e-mail du prestataire.");
      if (!mailReady()) throw fail("La messagerie n'est pas encore branchée. Copiez le message et envoyez-le vous-même.");
      await queueEmail(ctx, { to, toName: x.name, kind: "commande", subject: clean(a.subject, 200) || `Commande ${o.number}`, body: body(a.body), orderId: o._id, eventId: o.eventId });
      if (!x.email) await ctx.db.patch(x._id, { email: to });
    }
    await ctx.db.patch(o._id, cancelling ? { changed: undefined } : { status: "envoyee", sentAt: Date.now(), changed: undefined });
    await note(ctx, o, cancelling ? `Annulation de la commande ${o.number} annoncée à ${x.name}` : `Commande ${o.number} envoyée à ${x.name}`);
    return null;
  },
});
const note = (ctx: UserMutationCtx, o: Order, text: string) => log(ctx, { kind: "commande", text, by: "equipe", userId: ctx.user._id, eventId: o.eventId });

// ------------------------------------------------------------------------------------------------ étapes

export const confirm = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const o = await must(ctx, id, WHAT);
    if (o.status !== "envoyee") throw fail("Cette commande n'attend pas de confirmation.");
    await ctx.db.patch(id, { status: "confirmee", confirmedAt: Date.now() });
    return null;
  },
});

/** Enregistre la facture du prestataire, ou la corrige tant qu'elle n'est pas payée. */
export const invoice = mutation({
  args: { id: v.id("orders"), ref: v.optional(v.string()), cents: v.number(), dueOn: v.optional(v.string()), upload: v.optional(v.object({ storageId: v.id("_storage"), name: v.string() })) },
  handler: async (ctx, a) => {
    const o = await must(ctx, a.id, WHAT);
    if (o.status !== "envoyee" && o.status !== "confirmee" && o.status !== "facture") throw fail("La facture de cette commande ne peut pas être saisie maintenant.");
    if (a.dueOn && !isDay(a.dueOn)) throw fail("L'échéance n'est pas une date valable.");
    const cents = money(a.cents, "Le montant de la facture");
    const fileId = a.upload ? await saveFile(ctx, { ...a.upload, by: "equipe", eventId: o.eventId }) : o.invoice?.fileId;
    await ctx.db.patch(a.id, { status: "facture", confirmedAt: o.confirmedAt ?? Date.now(), invoice: { ref: clean(a.ref, 60), cents, dueOn: a.dueOn || undefined, fileId, at: o.invoice?.at ?? Date.now() } });
    if (!o.invoice) await note(ctx, o, `Facture reçue pour la commande ${o.number}, ${formatCents(cents)} HT`);
    return null;
  },
});

export const pay = mutation({
  args: { id: v.id("orders"), on: v.string(), by: vPayMethod },
  handler: async (ctx, { id, on, by }) => {
    const o = await must(ctx, id, WHAT);
    if (o.status !== "facture") throw fail(o.status === "payee" ? "Cette commande est déjà payée." : "Saisissez d'abord la facture du prestataire.");
    if (!isDay(on)) throw fail("La date du paiement n'est pas valable.");
    if (on > todayParis()) throw fail("La date du paiement est dans le futur.");
    await ctx.db.patch(id, { status: "payee", paidOn: on, paidBy: by });
    await note(ctx, o, `Commande ${o.number} payée, ${formatCents(o.invoice?.cents ?? o.totalCents)} HT`);
    return null;
  },
});

/** Revient à l'étape précédente, ou rétablit une commande annulée. */
export const back = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const o = await must(ctx, id, WHAT);
    if (o.status === "annulee") {
      const event = o.eventId ? await ctx.db.get(o.eventId) : null;
      if (event?.status === "annule") throw fail("L'événement est annulé : cette commande ne peut pas être rétablie.");
      // le prestataire déjà prévenu de l'annulation doit recevoir la commande à nouveau
      const told = o.sentAt !== undefined && !o.changed;
      await ctx.db.patch(id, { status: told || !o.sentAt ? "a_envoyer" : o.confirmedAt ? "confirmee" : "envoyee", changed: undefined, ...(told ? { sentAt: undefined, confirmedAt: undefined } : {}) });
    } else if (o.status === "payee") await ctx.db.patch(id, { status: "facture", paidOn: undefined, paidBy: undefined });
    else if (o.status === "facture") await ctx.db.patch(id, { status: "confirmee", invoice: undefined });
    else if (o.status === "confirmee") await ctx.db.patch(id, { status: "envoyee", confirmedAt: undefined });
    else if (o.status === "envoyee") await ctx.db.patch(id, { status: "a_envoyer", sentAt: undefined });
    else throw fail("Cette commande est déjà à la première étape.");
    return null;
  },
});

/** Annule la commande. Si le prestataire l'a reçue, l'écran demande de le prévenir. */
export const cancel = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const o = await must(ctx, id, WHAT);
    if (!isOpen(o)) throw fail(o.status === "annulee" ? "Cette commande est déjà annulée." : "Une commande facturée ne s'annule pas. Revenez d'abord à l'étape précédente.");
    await ctx.db.patch(id, { status: "annulee", changed: o.status !== "a_envoyer" || o.changed || undefined });
    await note(ctx, o, `Commande ${o.number} annulée`);
    return null;
  },
});
