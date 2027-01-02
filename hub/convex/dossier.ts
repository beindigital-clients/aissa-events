/** Le dossier d'un événement : tout ce que la page affiche, et les gestes qui lui appartiennent. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { explode, includesOf, stockNeeds } from "../shared/catalog";
import { daysBetween, isDay, isTime, longDay } from "../shared/dates";
import { formatCents } from "../shared/money";
import { fileView, saveFile } from "./files";
import { fail, mutation, query, requireAdmin, type UserMutationCtx } from "./lib/functions";
import { assertFree, catalogMap, clean, log, money, must, optional, todayParis } from "./model/core";
import { actionsFor, bilanOf, inventoryOf, loadDossier, shortages, suggestedKeep, type CostRow } from "./model/dossier";
import { amendmentChanges, cancelEvent, tickTask } from "./model/engine";
import { canEmail, mailReady, portalUrl, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";
import { vPayMethod } from "./schema";
import { greeting } from "../shared/labels";

/** Éléments du catalogue dont le nom annonce une décoration de table : le client choisit alors un style. */
const DECOR = /décoration de table/i;

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("events", a.id);
    const event = id ? await ctx.db.get(id) : null;
    if (!event) return null;
    const today = todayParis();
    // marge, bilan et dépenses : pour l'administration seulement
    const admin = ctx.user.role === "admin";
    const d = await loadDossier(ctx, event);
    const [items, vendorDocs, stock, gear, run, journal, sameDay, mails] = await Promise.all([
      catalogMap(ctx),
      ctx.db.query("vendors").collect(),
      ctx.db.query("stockItems").collect(),
      ctx.db.query("gear").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect(),
      ctx.db.query("runSteps").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect(),
      ctx.db.query("activity").withIndex("by_event", (q) => q.eq("eventId", event._id)).order("desc").take(60),
      ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", event.date)).collect(),
      ctx.db.query("emails").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect(),
    ]);
    const vendors = new Map(vendorDocs.map((x) => [x._id as string, x]));
    const vendorName = (x: string | undefined): string => (x ? vendors.get(x)?.name : undefined) ?? "Prestataire";
    const leaves = explode(event.lines, items);

    // ---- prestations : qui les fournit, et ce que contient une formule
    const lines = event.lines.map((l) => {
      const inside = explode([l], items);
      const parts = includesOf(l, items).map((c) => ({ name: c.name, qty: Math.round(c.qty * l.qty * 100) / 100 }));
      return { ...l, source: parts.length || inside.length > 1 ? "Pack" : inside[0]?.source === "prestataire" ? vendorName(inside[0].vendorId) : "Aïssa Events", parts };
    });

    // ---- matériel : ce que l'événement demande, et ce qui manque ce jour-là
    const rentals = (await Promise.all(sameDay.map((e) => ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", e._id)).collect()))).flat().filter((o) => o.rental);
    const lacking = new Map((event.status === "confirme" ? shortages(sameDay, stock, rentals, items) : []).map((s) => [s.stockItemId, s]));
    const needs = stockNeeds(event.lines, items);
    const material = stock.filter((s) => (needs.get(s._id) ?? 0) > 0 || gear.some((g) => g.stockItemId === s._id)).map((s) => {
      const g = gear.find((x) => x.stockItemId === s._id);
      return { _id: s._id, name: s.name, category: s.category, place: s.place ?? "", needed: needs.get(s._id) ?? 0, lacking: lacking.get(s._id)?.missing ?? 0, shared: sameDay.filter((e) => e.status === "confirme" && e.kind === "evenement").length > 1, out: g?.out ?? false, back: g?.back ?? false, missing: g?.missing ?? 0 };
    }).sort((x, y) => x.place.localeCompare(y.place) || x.name.localeCompare(y.name));

    // ---- coûts : libellés lisibles, et coût du catalogue à corriger après l'événement
    const bilan = bilanOf(d, items);
    const costRows = bilan.rows.map((r: CostRow) => {
      const mine = leaves.filter((l) => l.source === "prestataire" && l.vendorId === r.vendorId);
      const orders = d.orders.filter((o) => o.vendorId === r.vendorId && o.status !== "annulee");
      const name = r.kind === "prestataire" ? vendorName(r.vendorId) : r.kind === "interne" ? "Lieu et matériel" : r.kind === "retenue" ? "Retenue sur la caution" : (r.label ?? "Dépense");
      const what = r.kind === "prestataire" ? orders.map((o) => o.title).join(", ") || mine.map((l) => l.name).join(", ") : r.kind === "interne" ? "Charges du lieu, usure et lavage" : r.kind === "retenue" ? "Vient en déduction des dépenses" : "Dépense ajoutée";
      return { ...r, name, what, single: mine.length === 1 && mine[0].itemId ? mine[0] : null };
    });
    let advice: { itemId: string; vendor: string; item: string; diffCents: number; nowCents: number; realCents: number } | null = null;
    if (event.status === "termine" && !event.review) {
      for (const r of costRows) {
        if (!r.single || !r.known || r.realCents === r.plannedCents || r.realCents <= 0) continue;
        const realCents = Math.round(r.realCents / r.single.qty);
        // le coût à corriger est celui du catalogue, pas celui gardé dans l'événement
        const now = items.get(r.single.itemId!)?.costCents;
        if (now === undefined || realCents === now) continue;
        advice = { itemId: r.single.itemId!, vendor: r.name, item: r.single.name, diffCents: r.realCents - r.plannedCents, nowCents: now, realCents };
        break;
      }
    }

    const inventory = async (phase: "entree" | "sortie") => {
      const i = inventoryOf(d, phase);
      if (!i) return null;
      return { ...i, rooms: await Promise.all(i.rooms.map(async (r) => ({ ...r, photos: (await Promise.all(r.photos.map((p) => fileView(ctx, p)))).filter((p) => p !== null) }))), drawing: await fileView(ctx, i.signature?.fileId) };
    };
    const request = event.requestId ? await ctx.db.get(event.requestId) : null;
    return {
      event: admin ? event : { ...event, planned: undefined, review: event.review && { at: event.review.at } }, today, left: daysBetween(today, event.date), client: d.client, lines, mailReady: mailReady(),
      quote: d.quote ? { ...d.quote, portal: portalUrl(d.quote.token) } : null,
      requestId: request && !request.archivedAt ? request._id : null,
      amendments: d.amendments.map((x) => ({ ...x, changes: amendmentChanges(x) })).sort((x, y) => y.createdAt - x.createdAt),
      invoices: d.invoices.sort((x, y) => x.dueOn.localeCompare(y.dueOn) || x._creationTime - y._creationTime),
      orders: d.orders.map((o) => ({ ...o, vendor: vendorName(o.vendorId), trade: vendors.get(o.vendorId)?.trade ?? "", phone: vendors.get(o.vendorId)?.phone, contact: vendors.get(o.vendorId)?.contactName })).sort((x, y) => Number(x.status === "annulee") - Number(y.status === "annulee") || x.vendor.localeCompare(y.vendor)),
      tasks: d.tasks.sort((x, y) => x.order - y.order),
      run: run.sort((x, y) => x.order - y.order),
      expenses: await Promise.all((admin ? d.expenses : []).map(async (e) => ({ ...e, file: await fileView(ctx, e.fileId), vendor: e.vendorId ? vendorName(e.vendorId) : "" }))),
      entree: await inventory("entree"), sortie: await inventory("sortie"), suggestedKeepCents: suggestedKeep(d),
      insuranceFile: await fileView(ctx, event.insurance.fileId),
      material, bilan: admin ? { ...bilan, rows: costRows.map(({ single, ...r }) => ({ ...r, unitOf: single?.name })) } : null, advice: admin ? advice : null, actions: actionsFor(ctx.user, d, today), journal: journal.filter((j) => admin || j.kind !== "bilan"),
      hasDecor: event.lines.some((l) => DECOR.test(l.name)) || leaves.some((l) => DECOR.test(l.name)),
      /** Messages à envoyer soi-même : messagerie absente ou envoi refusé. */
      manual: mails.filter((m) => (m.status === "manuel" || m.status === "echec") && m.kind !== "alerte").map((m) => ({ _id: m._id, to: m.to, toName: m.toName ?? "", subject: m.subject, body: m.action ? `${m.body}\n\n${m.action.label} : ${m.action.url}` : m.body, error: m.error, at: m.createdAt })),
    };
  },
});
/** Les prestataires actifs, pour rattacher une dépense. */
export const vendorChoices = query({ args: {}, handler: async (ctx) => (await ctx.db.query("vendors").withIndex("by_name").collect()).filter((x) => !x.archivedAt).map((x) => ({ _id: x._id, name: x.name })) });

const actor = (ctx: UserMutationCtx) => ({ by: "equipe" as const, userId: ctx.user._id });

/** L'événement, s'il peut encore changer. */
async function live(ctx: UserMutationCtx, id: Id<"events">): Promise<Doc<"events">> {
  const e = await must(ctx, id, "Cet événement");
  if (e.kind !== "evenement") throw fail("Cette fiche n'est pas un événement.");
  if (e.status === "annule") throw fail("Cet événement est annulé : son dossier ne change plus.");
  return e;
}
/** Le dossier d'un événement signé : ses coûts ne bougent plus une fois le bilan conclu. */
async function openBooks(ctx: UserMutationCtx, id: Id<"events">): Promise<Doc<"events">> {
  const e = await live(ctx, id);
  if (e.review) throw fail("Le bilan est conclu. Rouvrez-le d'abord, dans l'onglet Finances.");
  return e;
}
/** La caution d'un événement annulé se rend aussi. */
async function cautionOf(ctx: UserMutationCtx, id: Id<"events">): Promise<Doc<"events">> {
  const e = await must(ctx, id, "Cet événement");
  return e.kind === "evenement" && e.status === "annule" ? e : openBooks(ctx, id);
}
const pastDay = (on: string, what: string): string => {
  if (!isDay(on)) throw fail(`Indiquez ${what}.`);
  if (on > todayParis()) throw fail("Cette date est dans le futur.");
  return on;
};

// ------------------------------------------------------------------------------------------------ informations et suivi

export const saveDetails = mutation({
  args: { id: v.id("events"), name: v.string(), startTime: v.string(), endTime: v.string(), venueAddress: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const e = await live(ctx, a.id);
    const name = clean(a.name, 120);
    if (!name) throw fail("Donnez un nom à cet événement.");
    if ((a.startTime && !isTime(a.startTime)) || (a.endTime && !isTime(a.endTime)) || !a.startTime !== !a.endTime) throw fail("Indiquez l'heure de début et l'heure de fin.");
    const times = { startTime: a.startTime || undefined, endTime: a.endTime || undefined };
    if (e.status === "confirme" && (times.startTime !== e.startTime || times.endTime !== e.endTime)) await assertFree(ctx, { date: e.date, venue: e.venue, ...times, exceptEventId: e._id });
    await ctx.db.patch(a.id, { name, ...times, ...(e.venue === "exterieur" ? { venueAddress: optional(a.venueAddress, 300) } : {}) });
    return null;
  },
});
export const saveNotes = mutation({
  args: { id: v.id("events"), notes: v.string() },
  handler: async (ctx, a): Promise<null> => {
    await must(ctx, a.id, "Cet événement");
    await ctx.db.patch(a.id, { notes: optional(a.notes, 5000) });
    return null;
  },
});

/** Le choix du client, noté par Aïssa. Un nombre d'invités différent du devis demande une modification ; le même vaut confirmation. */
export const saveChoices = mutation({
  args: { id: v.id("events"), guests: v.number(), style: v.optional(v.string()), note: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const e = await live(ctx, a.id);
    if (!Number.isInteger(a.guests) || a.guests < 1 || a.guests > 5000) throw fail("Le nombre d'invités n'est pas valable.");
    const same = a.guests === e.guests;
    await ctx.db.patch(a.id, { choices: { guests: same ? undefined : a.guests, guestsConfirmedAt: Date.now(), style: optional(a.style, 60), note: optional(a.note, 2000) } });
    await tickTask(ctx, a.id, "invites", same);
    return null;
  },
});

/** L'acompte et le solde se cochent par leur paiement, jamais à la main tant qu'une facture les attend. */
export const setTask = mutation({
  args: { id: v.id("tasks"), done: v.boolean() },
  handler: async (ctx, a): Promise<null> => {
    const t = await must(ctx, a.id, "Cette étape");
    const e = await live(ctx, t.eventId);
    if (t.key === "acompte" || t.key === "solde") {
      const mine = (await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", t.eventId)).collect()).filter((i) => i.kind === t.key && i.status !== "annulee");
      if (a.done && mine.some((i) => i.status !== "payee")) throw fail("Cette étape se coche toute seule quand la facture est marquée payée.");
      if (!a.done && mine.length > 0 && mine.every((i) => i.status === "payee")) throw fail("La facture est payée : cette étape reste cochée.");
    }
    if (t.key === "invites" && a.done) {
      if (e.choices.guests !== undefined && e.choices.guests !== e.guests) throw fail(`Le client annonce ${e.choices.guests} invités. Préparez la modification avant de cocher cette étape.`);
      await ctx.db.patch(e._id, { choices: { ...e.choices, guestsConfirmedAt: e.choices.guestsConfirmedAt ?? Date.now() } });
    }
    await ctx.db.patch(a.id, { doneAt: a.done ? Date.now() : undefined });
    return null;
  },
});
export const saveTask = mutation({
  args: { eventId: v.id("events"), id: v.optional(v.id("tasks")), label: v.string(), dueOn: v.string(), who: v.string() },
  handler: async (ctx, a): Promise<null> => {
    await live(ctx, a.eventId);
    const label = clean(a.label, 160);
    if (!label) throw fail("Décrivez ce qu'il y a à faire.");
    if (!isDay(a.dueOn)) throw fail("Choisissez une date.");
    const doc = { label, dueOn: a.dueOn, who: clean(a.who, 60) || "Aïssa" };
    if (a.id) {
      const t = await must(ctx, a.id, "Cette étape");
      if (t.eventId !== a.eventId) throw fail("Cette étape appartient à un autre événement.");
      await ctx.db.patch(a.id, doc);
      return null;
    }
    const all = await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", a.eventId)).collect();
    if (all.length >= 200) throw fail("Cette liste est déjà très longue. Supprimez des étapes avant d'en ajouter.");
    await ctx.db.insert("tasks", { eventId: a.eventId, ...doc, order: all.reduce((m, t) => Math.max(m, t.order), -1) + 1 });
    return null;
  },
});
export const removeTask = mutation({
  args: { id: v.id("tasks") },
  handler: async (ctx, { id }): Promise<null> => {
    await live(ctx, (await must(ctx, id, "Cette étape")).eventId);
    await ctx.db.delete(id);
    return null;
  },
});

export const cancel = mutation({
  args: { id: v.id("events"), reason: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    requireAdmin(ctx.user);
    await live(ctx, a.id);
    await cancelEvent(ctx, a.id, optional(a.reason, 500), actor(ctx));
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ assurance et caution

const atHome = (e: Doc<"events">): void => {
  if (e.venue !== "espace") throw fail("Cet événement n'a pas lieu à l'Espace Events.");
};

/** Demande l'attestation au client. `sent` : le message part vraiment ; sinon il est à envoyer soi-même. */
export const askInsurance = mutation({
  args: { id: v.id("events") },
  handler: async (ctx, { id }): Promise<{ sent: boolean; text: string }> => {
    const e = await live(ctx, id);
    atHome(e);
    if (e.insurance.status === "verifiee" || e.insurance.status === "deposee") throw fail("L'attestation est déjà arrivée.");
    const [client, quote] = await Promise.all([e.clientId ? ctx.db.get(e.clientId) : null, e.quoteId ? ctx.db.get(e.quoteId) : null]);
    const url = quote ? portalUrl(quote.token) : "";
    const body = `${greeting(client)},\n\nPour vous remettre les clés de l'Espace Events le ${longDay(e.date)}, j'ai besoin de votre attestation d'assurance responsabilité civile. Votre assureur vous l'envoie en général le jour même.\n\nVous pouvez la déposer dans votre espace client.\n\nMerci,\n${(await settingsOf(ctx)).ownerName}`;
    await ctx.db.patch(id, { insurance: { ...e.insurance, status: "demandee" } });
    if (canEmail(client)) await queueEmail(ctx, { to: client.email, toName: client.name, kind: "assurance", subject: "Votre attestation d'assurance", body, action: url ? { label: "Déposer mon attestation", url } : undefined, eventId: id, quoteId: quote?._id });
    await log(ctx, { kind: "assurance", text: "Attestation d'assurance demandée au client", ...actor(ctx), eventId: id, clientId: e.clientId });
    return { sent: canEmail(client) && mailReady(), text: url ? `${body}\n\nVotre espace client : ${url}` : body };
  },
});

/** Vérifie, refuse, ou range une attestation reçue autrement que par l'espace client. */
export const setInsurance = mutation({
  args: { id: v.id("events"), status: v.union(v.literal("attendue"), v.literal("demandee"), v.literal("verifiee")), file: v.optional(v.object({ storageId: v.id("_storage"), name: v.string() })) },
  handler: async (ctx, a): Promise<null> => {
    const e = await live(ctx, a.id);
    atHome(e);
    const fileId = a.file ? await saveFile(ctx, { ...a.file, by: "equipe", eventId: a.id }) : a.status === "verifiee" ? e.insurance.fileId : undefined;
    await ctx.db.patch(a.id, { insurance: { status: a.status, fileId } });
    await log(ctx, { kind: "assurance", text: a.status === "verifiee" ? "Attestation d'assurance vérifiée" : "Attestation d'assurance à redemander", ...actor(ctx), eventId: a.id, clientId: e.clientId });
    return null;
  },
});

export const receiveCaution = mutation({
  args: { id: v.id("events"), cents: v.number(), method: vPayMethod, on: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const e = await live(ctx, a.id);
    atHome(e);
    if (e.status === "option") throw fail("Le devis n'est pas encore signé.");
    if (e.caution.status !== "attendue") throw fail("La caution est déjà enregistrée.");
    await ctx.db.patch(a.id, { caution: { cents: money(a.cents, "Le montant de la caution", 1), status: "recue", method: a.method, receivedOn: pastDay(a.on, "le jour où vous avez reçu la caution"), keptCents: 0 } });
    await log(ctx, { kind: "caution", text: `Caution de ${formatCents(a.cents)} reçue`, ...actor(ctx), eventId: a.id, clientId: e.clientId });
    return null;
  },
});
export const returnCaution = mutation({
  args: { id: v.id("events"), keptCents: v.number(), reason: v.optional(v.string()), on: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const e = await cautionOf(ctx, a.id);
    if (e.caution.status !== "recue") throw fail(e.caution.status === "rendue" ? "La caution est déjà rendue." : "La caution n'est pas encore reçue.");
    const kept = money(a.keptCents, "Le montant retenu");
    if (kept > e.caution.cents) throw fail("Vous ne pouvez pas retenir plus que la caution.");
    const reason = optional(a.reason, 500);
    if (kept > 0 && !reason) throw fail("Expliquez la retenue : le client la lira.");
    const on = pastDay(a.on, "le jour où vous rendez la caution");
    if (e.caution.receivedOn && on < e.caution.receivedOn) throw fail("La caution ne peut pas être rendue avant d'être reçue.");
    await ctx.db.patch(a.id, { caution: { ...e.caution, status: "rendue", returnedOn: on, keptCents: kept, keptReason: kept > 0 ? reason : undefined } });
    await log(ctx, { kind: "caution", text: kept > 0 ? `Caution rendue, ${formatCents(kept)} retenus : ${reason}` : "Caution rendue en entier", ...actor(ctx), eventId: a.id, clientId: e.clientId });
    return null;
  },
});
/** Corrige une erreur : la caution revient à l'étape précédente. */
export const reopenCaution = mutation({
  args: { id: v.id("events") },
  handler: async (ctx, { id }): Promise<null> => {
    const e = await cautionOf(ctx, id);
    if (e.caution.status === "attendue") throw fail("La caution n'est pas encore reçue.");
    const back = e.caution.status === "rendue";
    await ctx.db.patch(id, { caution: back ? { ...e.caution, status: "recue", returnedOn: undefined, keptCents: 0, keptReason: undefined } : { cents: e.caution.cents, status: "attendue", keptCents: 0 } });
    await log(ctx, { kind: "caution", text: back ? "Retour de la caution corrigé" : "Réception de la caution corrigée", ...actor(ctx), eventId: id, clientId: e.clientId });
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ matériel

/** Coche un article sorti de la réserve, puis revenu. `missing` : ce qui n'est pas revenu. */
export const setGear = mutation({
  args: { eventId: v.id("events"), stockItemIds: v.array(v.id("stockItems")), out: v.optional(v.boolean()), back: v.optional(v.boolean()), missing: v.optional(v.number()) },
  handler: async (ctx, a): Promise<null> => {
    await live(ctx, a.eventId);
    if (a.missing !== undefined && (!Number.isInteger(a.missing) || a.missing < 0 || a.missing > 100_000)) throw fail("Le nombre d'articles manquants n'est pas valable.");
    const rows = await ctx.db.query("gear").withIndex("by_event", (q) => q.eq("eventId", a.eventId)).collect();
    for (const stockItemId of a.stockItemIds) {
      await must(ctx, stockItemId, "Cet article");
      const had = rows.find((g) => g.stockItemId === stockItemId);
      const next = { out: a.out ?? had?.out ?? false, back: a.back ?? had?.back ?? false, missing: a.missing ?? had?.missing ?? 0 };
      if (a.back || next.missing > 0) next.out = true;
      if (a.out === false) Object.assign(next, { back: false, missing: 0 });
      if (had) await ctx.db.patch(had._id, next);
      else await ctx.db.insert("gear", { eventId: a.eventId, stockItemId, ...next });
    }
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ jour J

/** Une soirée passe minuit : avant 7 h du matin, l'étape appartient à la fin du déroulé. */
const nightly = (t: string): string => (t < "07:00" ? `2${t}` : `1${t}`);
async function renumber(ctx: UserMutationCtx, steps: readonly Doc<"runSteps">[]): Promise<void> {
  for (const [order, s] of steps.entries()) if (s.order !== order) await ctx.db.patch(s._id, { order });
}
const runOf = async (ctx: UserMutationCtx, eventId: Id<"events">) => (await ctx.db.query("runSteps").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()).sort((x, y) => x.order - y.order);

export const saveRunStep = mutation({
  args: { eventId: v.id("events"), id: v.optional(v.id("runSteps")), time: v.string(), label: v.string(), who: v.string(), key: v.boolean() },
  handler: async (ctx, a): Promise<null> => {
    await live(ctx, a.eventId);
    if (!isTime(a.time)) throw fail("Indiquez l'heure.");
    const label = clean(a.label, 160);
    if (!label) throw fail("Décrivez ce qui se passe à cette heure.");
    const doc = { time: a.time, label, who: clean(a.who, 80), key: a.key };
    const old = a.id ? await must(ctx, a.id, "Cette étape") : null;
    if (old && old.eventId !== a.eventId) throw fail("Cette étape appartient à un autre événement.");
    if (old) await ctx.db.patch(old._id, doc);
    if (old && old.time === a.time) return null;
    const rest = (await runOf(ctx, a.eventId)).filter((s) => s._id !== old?._id);
    if (rest.length >= 200) throw fail("Ce déroulé est déjà très long.");
    const mine = old?._id ?? (await ctx.db.insert("runSteps", { eventId: a.eventId, ...doc, order: rest.length }));
    const at = rest.findIndex((s) => nightly(s.time) > nightly(a.time));
    rest.splice(at < 0 ? rest.length : at, 0, (await ctx.db.get(mine))!);
    await renumber(ctx, rest);
    return null;
  },
});
export const moveRunStep = mutation({
  args: { id: v.id("runSteps"), by: v.union(v.literal(-1), v.literal(1)) },
  handler: async (ctx, a): Promise<null> => {
    const s = await must(ctx, a.id, "Cette étape");
    await live(ctx, s.eventId);
    const all = await runOf(ctx, s.eventId);
    const i = all.findIndex((x) => x._id === a.id);
    const j = i + a.by;
    if (j < 0 || j >= all.length) return null;
    [all[i], all[j]] = [all[j], all[i]];
    await renumber(ctx, all);
    return null;
  },
});
export const removeRunStep = mutation({
  args: { id: v.id("runSteps") },
  handler: async (ctx, { id }): Promise<null> => {
    await live(ctx, (await must(ctx, id, "Cette étape")).eventId);
    await ctx.db.delete(id);
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ dépenses et bilan

export const saveExpense = mutation({
  args: { eventId: v.id("events"), id: v.optional(v.id("expenses")), label: v.string(), category: v.string(), cents: v.number(), on: v.string(), vendorId: v.optional(v.id("vendors")), file: v.optional(v.object({ storageId: v.id("_storage"), name: v.string() })) },
  handler: async (ctx, a): Promise<null> => {
    requireAdmin(ctx.user);
    await openBooks(ctx, a.eventId);
    const label = clean(a.label, 160);
    if (!label) throw fail("Décrivez la dépense.");
    const old = a.id ? await must(ctx, a.id, "Cette dépense") : null;
    if (old && old.eventId !== a.eventId) throw fail("Cette dépense appartient à un autre événement.");
    if (a.vendorId) await must(ctx, a.vendorId, "Ce prestataire");
    const fileId = a.file ? await saveFile(ctx, { ...a.file, by: "equipe", eventId: a.eventId }) : old?.fileId;
    const doc = { eventId: a.eventId, label, category: clean(a.category, 60) || "Autre", cents: money(a.cents, "Le montant", 1), on: pastDay(a.on, "le jour de la dépense"), vendorId: a.vendorId, fileId };
    if (old) await ctx.db.patch(old._id, doc);
    else await ctx.db.insert("expenses", doc);
    return null;
  },
});
export const removeExpense = mutation({
  args: { id: v.id("expenses") },
  handler: async (ctx, { id }): Promise<null> => {
    requireAdmin(ctx.user);
    const e = await must(ctx, id, "Cette dépense");
    if (!e.eventId) throw fail("Cette dépense n'appartient pas à un événement.");
    await openBooks(ctx, e.eventId);
    await ctx.db.delete(id);
    return null;
  },
});

export const closeReview = mutation({
  args: { id: v.id("events"), note: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    requireAdmin(ctx.user);
    const e = await openBooks(ctx, a.id);
    if (e.status !== "termine") throw fail("Le bilan se conclut après l'événement.");
    await ctx.db.patch(a.id, { review: { at: Date.now(), note: optional(a.note, 2000) } });
    const b = bilanOf(await loadDossier(ctx, e), await catalogMap(ctx));
    await log(ctx, { kind: "bilan", text: `Bilan conclu, marge de ${formatCents(b.realMarginCents)}`, ...actor(ctx), eventId: a.id, clientId: e.clientId });
    return null;
  },
});
export const reopenReview = mutation({
  args: { id: v.id("events") },
  handler: async (ctx, { id }): Promise<null> => {
    requireAdmin(ctx.user);
    const e = await live(ctx, id);
    if (!e.review) throw fail("Le bilan n'est pas conclu.");
    await ctx.db.patch(id, { review: undefined });
    return null;
  },
});

/** Le coût constaté devient celui du catalogue, pour les prochains devis. Les événements déjà signés gardent leur coût prévu. */
export const applyCost = mutation({
  args: { itemId: v.id("catalogItems"), costCents: v.number() },
  handler: async (ctx, a): Promise<null> => {
    requireAdmin(ctx.user);
    await must(ctx, a.itemId, "Cette prestation");
    await ctx.db.patch(a.itemId, { costCents: money(a.costCents, "Le coût"), costPending: undefined });
    return null;
  },
});

