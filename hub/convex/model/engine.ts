/**
 * Le cœur du hub : ce qui se passe quand un client signe, quand une modification est acceptée, quand une facture est émise. Tous les
 * écrans et l'espace client passent par ici, pour que le devis, l'événement, les factures et les commandes restent d'accord.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { costsOf, freezeLines, linesTotal, refreshCosts, type CatalogLike, type Costs } from "../../shared/catalog";
import { addDays, daysBetween, isDay, longDay, shortDay, type Day } from "../../shared/dates";
import { formatCents, formatQty, share } from "../../shared/money";
import { amendmentChanges } from "../../shared/quotes";
import { sha256Hex } from "../lib/authCore";
import { fail } from "../lib/functions";
import { assertFree, catalogMap, log, must, nextNumber, todayParis } from "./core";
import { canEmail, portalUrl, queueEmail } from "./mail";
import { companyOf, settingsOf } from "./settings";
import { greeting } from "../../shared/labels";

type Signature = NonNullable<Doc<"quotes">["signature"]>;
export type Actor = { by: "equipe" | "client" | "systeme"; userId?: Id<"users"> };

/** Total TTC d'un devis, remise déduite. */
export const quoteTotal = (q: { lines: Doc<"quotes">["lines"]; discountCents: number }): number => linesTotal(q.lines) - q.discountCents;
/** Deux valeurs identiques, quel que soit l'ordre de leurs champs (Convex les range par ordre alphabétique). */
export const same = (a: unknown, b: unknown): boolean => {
  const flat = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
  return flat(a) === flat(b);
};
const maxDay = (a: Day, b: Day): Day => (a > b ? a : b);
const minDay = (a: Day, b: Day): Day => (a < b ? a : b);

/** Une signature à enregistrer. `at` : jour de signature d'un document papier, sinon maintenant. */
export type SignatureInput = Omit<Signature, "at" | "hash"> & { at?: number };

/** Empreinte de ce que le client a lu : prestations et ce qu'elles comprennent, prix, date et contrat. */
export const quoteHash = (q: Doc<"quotes">): Promise<string> =>
  sha256Hex(JSON.stringify([q.number, q.eventName, q.eventDate, q.startTime ?? "", q.endTime ?? "", q.guests, q.venue, q.venueAddress ?? "", q.lines.map((l) => [l.name, l.description ?? "", l.qty, l.priceCents, ...(l.frozen?.includes.length ? [l.frozen.includes.map((c) => [c.name, c.qty])] : [])]), q.discountCents, q.totalCents, q.vatMode, q.vatRateBp, q.depositPct, q.balanceDays, q.cautionCents, q.validUntil, q.message ?? "", q.clauses.map((c) => [c.title, c.body]), Object.entries(q.company).sort(([a], [b]) => (a < b ? -1 : 1))]));

/** Le devis tel que le client le lit : un devis parti sans sa composition montre celle du catalogue, et c'est elle qu'il signe. Un devis signé ne change plus. */
export const readable = (q: Doc<"quotes">, items: ReadonlyMap<string, CatalogLike>): Doc<"quotes"> => (q.status === "signe" ? q : { ...q, lines: freezeLines(q.lines, items, q.lines) });

/** Empreinte d'une modification : tout sauf les coûts, que le client ne voit pas. */
export const amendmentHash = (a: Pick<Doc<"amendments">, "number" | "before" | "after">): Promise<string> => {
  const read = (t: Doc<"amendments">["after"]) => ({ ...t, lines: t.lines.map(({ frozen, ...l }) => (frozen ? { ...l, includes: frozen.includes.map((c) => [c.name, c.qty]) } : l)) });
  return sha256Hex(JSON.stringify([a.number, read(a.before), read(a.after)]));
};

/** Horaires après accord : ceux de la modification si elle les change, sinon ceux du dossier, même corrigés depuis l'envoi. */
export const hoursAfter = (event: Doc<"events">, { before: b, after: a }: Pick<Doc<"amendments">, "before" | "after">): { startTime?: string; endTime?: string } =>
  a.startTime && a.endTime && (a.startTime !== b.startTime || a.endTime !== b.endTime) ? { startTime: a.startTime, endTime: a.endTime } : { startTime: event.startTime, endTime: event.endTime };

// ------------------------------------------------------------------------------------------------ événement en option

/** À l'envoi du devis, la date apparaît dans le calendrier « en option ». Elle n'est bloquée qu'à la signature. */
export async function ensureOption(ctx: MutationCtx, q: Doc<"quotes">): Promise<Id<"events">> {
  const shared = { name: q.eventName, clientId: q.clientId, type: q.eventType, date: q.eventDate, startTime: q.startTime, endTime: q.endTime, guests: q.guests, venue: q.venue, venueAddress: q.venueAddress, lines: q.lines, discountCents: q.discountCents, totalCents: q.totalCents, quoteId: q._id, requestId: q.requestId };
  const had = q.eventId ? await ctx.db.get(q.eventId) : null;
  if (had) {
    if (had.status === "option" || had.status === "annule") await ctx.db.patch(had._id, { ...shared, status: "option", cancelledAt: undefined, cancelReason: undefined, caution: { ...had.caution, cents: q.cautionCents } });
    return had._id;
  }
  const eventId = await ctx.db.insert("events", { ...shared, kind: "evenement", status: "option", choices: {}, insurance: { status: "attendue" }, caution: { cents: q.cautionCents, status: "attendue", keptCents: 0 } });
  await ctx.db.patch(q._id, { eventId });
  return eventId;
}

/** Le devis n'aboutit pas : refusé par le client, ou annulé par l'agence. La date en option se libère. */
export async function closeQuote(ctx: MutationCtx, quoteId: Id<"quotes">, as: "refuse" | "annule", reason: string | undefined, actor: Actor): Promise<void> {
  const q = await must(ctx, quoteId, "Ce devis");
  if (q.status !== "envoye") throw fail(q.status === "signe" ? "Ce devis est signé. Annulez plutôt l'événement, depuis son dossier." : "Ce devis n'attend pas de réponse.");
  const at = Date.now();
  await ctx.db.patch(quoteId, { status: as, updatedAt: at, refusedAt: at, refusedReason: reason });
  const event = q.eventId ? await ctx.db.get(q.eventId) : null;
  if (event?.status === "option" && event.quoteId === quoteId) await ctx.db.patch(event._id, { status: "annule", cancelledAt: at, cancelReason: reason ?? (as === "refuse" ? "Devis refusé" : "Devis annulé") });
  const request = q.requestId ? await ctx.db.get(q.requestId) : null;
  if (request?.status === "devis" && request.quoteId === quoteId) await ctx.db.patch(request._id, { status: as === "refuse" ? "perdu" : "repondu" });
  await log(ctx, { kind: "devis", text: `Devis ${q.number} ${as === "refuse" ? "refusé" : "annulé"}${reason ? ` : ${reason}` : ""}`, ...actor, quoteId, clientId: q.clientId, eventId: q.eventId, requestId: q.requestId });
}

// ------------------------------------------------------------------------------------------------ signature

/** Le client accepte le devis et le contrat : événement confirmé, factures, commandes et liste de préparation créés d'un coup. */
export async function signQuote(ctx: MutationCtx, quoteId: Id<"quotes">, sig: SignatureInput, actor: Actor): Promise<Id<"events">> {
  const stored = await must(ctx, quoteId, "Ce devis");
  const items = await catalogMap(ctx);
  const q = readable(stored, items);
  const today = todayParis();
  if (q.status === "signe") throw fail("Ce devis est déjà signé.");
  if (q.status !== "envoye" && sig.way === "en_ligne") throw fail("Ce devis ne peut plus être signé. Contactez Aïssa Events.");
  if (q.status !== "envoye" && q.status !== "brouillon") throw fail("Ce devis ne peut plus être signé.");
  if (q.lines.length === 0) throw fail("Ajoutez au moins une prestation avant de faire signer ce devis.");
  if (q.eventDate < today) throw fail("La date de l'événement est passée.");
  if (sig.way === "en_ligne" && q.validUntil < today) throw fail("Ce devis n'est plus valable. Demandez-en un nouveau à Aïssa Events.");
  await assertFree(ctx, { date: q.eventDate, venue: q.venue, startTime: q.startTime, endTime: q.endTime, exceptEventId: q.eventId });

  const at = Date.now();
  if (sig.at !== undefined && sig.at > at) throw fail("La date de signature est dans le futur.");
  await ctx.db.patch(quoteId, { status: "signe", lines: q.lines, signature: { ...sig, at: sig.at ?? at, hash: await quoteHash(q) }, updatedAt: at });
  const eventId = await ensureOption(ctx, q);
  const lines = refreshCosts(q.lines, items);
  const costs = costsOf(lines, items);
  await ctx.db.patch(eventId, { status: "confirme", lines, planned: plannedOf(costs) });

  await createInvoices(ctx, q, eventId, actor);
  // un prestataire au coût encore inconnu se réserve aussi : sa commande part alors de zéro
  for (const v of costs.vendors) await createVendorOrder(ctx, eventId, q.eventDate, v.vendorId as Id<"vendors">, v.leaves.map((l) => ({ name: l.name, qty: l.qty, unitCents: l.costCents })));
  await createPreparation(ctx, eventId, q.eventDate);
  const deposit = share(q.totalCents, q.depositPct);
  if (deposit === 0) await tickTask(ctx, eventId, "acompte", true);
  if (deposit === q.totalCents) await tickTask(ctx, eventId, "solde", true);

  const request = q.requestId ? await ctx.db.get(q.requestId) : null;
  if (request) await ctx.db.patch(request._id, { status: "gagne", eventId });
  const client = await ctx.db.get(q.clientId);
  await log(ctx, { kind: "signature", text: `Devis ${q.number} signé par ${sig.name}${sig.way === "papier" ? ", sur papier" : ""}`, ...actor, eventId, quoteId, clientId: q.clientId });
  if (sig.way === "en_ligne") {
    const s = await settingsOf(ctx);
    if (canEmail(client)) await queueEmail(ctx, { to: client.email, toName: client.name, kind: "signature", subject: `Votre réservation du ${longDay(q.eventDate)}`, body: `${greeting(client)},\n\nVotre devis ${q.number} est signé. ${deposit > 0 ? `La date du ${longDay(q.eventDate)} sera bloquée à la réception de l'acompte de ${formatCents(deposit)}.` : `La date du ${longDay(q.eventDate)} est réservée.`}\n\nVotre espace client réunit votre devis, votre contrat et vos factures.\n\nMerci,\n${s.ownerName}`, action: { label: "Ouvrir mon espace client", url: portalUrl(q.token) }, quoteId, eventId });
    if (s.email) await queueEmail(ctx, { to: s.email, kind: "alerte", subject: `${sig.name} a signé le devis ${q.number}`, body: `${q.eventName}, ${longDay(q.eventDate)}.\nMontant : ${formatCents(q.totalCents)}.\n\nL'événement, les factures et les commandes sont prêts dans le hub.`, action: { label: "Ouvrir le dossier", url: `${process.env.APP_URL ?? ""}/evenements/${eventId}` }, quoteId, eventId });
  }
  return eventId;
}

export const plannedOf = (c: Costs): NonNullable<Doc<"events">["planned"]> => ({ vendors: c.vendors.map((v) => ({ vendorId: v.vendorId as Id<"vendors">, cents: v.cents })), internalCents: c.internalCents });

async function createPreparation(ctx: MutationCtx, eventId: Id<"events">, date: Day): Promise<void> {
  const s = await settingsOf(ctx);
  const today = todayParis();
  if (!(await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", eventId)).first())) {
    for (const [order, t] of s.checklist.entries()) await ctx.db.insert("tasks", { eventId, key: t.key, label: t.label, who: t.who, dueOn: maxDay(addDays(date, t.offsetDays), today), order });
  }
  if (!(await ctx.db.query("runSteps").withIndex("by_event", (q) => q.eq("eventId", eventId)).first())) {
    for (const [order, r] of s.run.entries()) await ctx.db.insert("runSteps", { eventId, ...r, order });
  }
}

/** Coche l'étape liée à un fait (acompte reçu, invités confirmés), ou la rouvre. */
export async function tickTask(ctx: MutationCtx, eventId: Id<"events">, key: string, done: boolean): Promise<void> {
  for (const t of await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) if (t.key === key && (t.doneAt !== undefined) !== done) await ctx.db.patch(t._id, { doneAt: done ? Date.now() : undefined });
}

// ------------------------------------------------------------------------------------------------ factures

const KIND = { acompte: "Acompte", solde: "Solde", complement: "Complément", avoir: "Avoir" } as const;

/** Acompte émis tout de suite (à régler sous 7 jours) ; solde prévu, émis quinze jours avant son échéance. */
async function createInvoices(ctx: MutationCtx, q: Doc<"quotes">, eventId: Id<"events">, actor: Actor): Promise<void> {
  const today = todayParis();
  const deposit = share(q.totalCents, q.depositPct);
  const base = { eventId, quoteId: q._id, clientId: q.clientId, vatMode: q.vatMode, vatRateBp: q.vatRateBp };
  if (deposit > 0) {
    const id = await ctx.db.insert("invoices", { ...base, kind: "acompte", status: "prevue", amountCents: deposit, label: `Acompte de ${q.depositPct} %, ${q.eventName}`, issueOn: today, dueOn: minDay(addDays(today, 7), q.eventDate) });
    await issueInvoice(ctx, id, actor);
  }
  const rest = q.totalCents - deposit;
  if (rest > 0) {
    const dueOn = maxDay(addDays(q.eventDate, -q.balanceDays), today);
    await ctx.db.insert("invoices", { ...base, kind: "solde", status: "prevue", amountCents: rest, label: `Solde, ${q.eventName}`, issueOn: maxDay(addDays(dueOn, -15), today), dueOn });
  }
}

/** Attribue le numéro et fige l'émetteur et le client. Une facture émise ne se modifie plus : elle se corrige par un avoir. */
export async function issueInvoice(ctx: MutationCtx, id: Id<"invoices">, actor: Actor): Promise<void> {
  const inv = await must(ctx, id, "Cette facture");
  if (inv.status !== "prevue") throw fail("Cette facture est déjà émise.");
  const today = todayParis();
  // tout ce qui peut échouer passe avant le numéro
  const client = await must(ctx, inv.clientId, "Ce client");
  const detail = await invoiceDetail(ctx, inv);
  const s = await settingsOf(ctx);
  const number = await nextNumber(ctx, "facture");
  await ctx.db.patch(id, {
    number, status: "emise", issuedAt: Date.now(), issueOn: today, dueOn: maxDay(inv.dueOn, today), company: companyOf(s),
    clientSnapshot: { name: client.name, address: client.address ?? "", email: client.email ?? "", siret: client.siret ?? "", contactName: client.contactName, kind: client.kind },
    detail,
  });
  await log(ctx, { kind: "facture", text: `${KIND[inv.kind]} ${number} émis, ${formatCents(inv.amountCents)}`, ...actor, eventId: inv.eventId, clientId: inv.clientId });
}

/** Ce que la facture raconte, figé à l'émission. Le solde reprend les prestations et déduit ce qui est déjà facturé. */
async function invoiceDetail(ctx: MutationCtx, inv: Doc<"invoices">): Promise<Doc<"invoices">["detail"]> {
  const [event, quote] = await Promise.all([must(ctx, inv.eventId, "Cet événement"), must(ctx, inv.quoteId, "Ce devis")]);
  const base = { quoteNumber: quote.number, eventName: event.name, eventDate: event.date };
  if (inv.kind !== "solde") return base;
  const already = (await eventInvoices(ctx, inv.eventId)).flatMap((i) => (i._id !== inv._id && i.number && (i.status === "emise" || i.status === "payee") ? [{ number: i.number, label: KIND[i.kind], cents: i.amountCents }] : []));
  if (event.totalCents - already.reduce((a, i) => a + i.cents, 0) !== inv.amountCents) return base;
  return { ...base, lines: event.lines.map(({ frozen, ...l }) => (void frozen, l)), discountCents: event.discountCents, totalCents: event.totalCents, already };
}

const eventInvoices = (ctx: MutationCtx, eventId: Id<"events">): Promise<Doc<"invoices">[]> => ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect();
/** Avoirs d'une facture, encore à déduire ou à rembourser. */
const openCredits = async (ctx: MutationCtx, inv: Doc<"invoices">): Promise<Doc<"invoices">[]> => (await eventInvoices(ctx, inv.eventId)).filter((i) => i.kind === "avoir" && i.refInvoiceId === inv._id && i.status === "emise");
const sumOf = (list: readonly Doc<"invoices">[]): number => list.reduce((a, i) => a + i.amountCents, 0);

/** Une facture émise part au client, avec le lien de son espace. */
export async function emailInvoice(ctx: MutationCtx, id: Id<"invoices">, reminder: boolean): Promise<boolean> {
  const inv = await must(ctx, id, "Cette facture");
  const [client, quote, { ownerName }] = await Promise.all([ctx.db.get(inv.clientId), ctx.db.get(inv.quoteId), settingsOf(ctx)]);
  if (!canEmail(client) || !quote || !inv.number) return false;
  const credit = inv.kind === "avoir";
  const owed = credit ? inv.amountCents : inv.amountCents + sumOf(await openCredits(ctx, inv));
  const hello = `${greeting(client)},`;
  const what = `${KIND[inv.kind].toLowerCase()} de ${formatCents(Math.abs(owed))}`;
  await queueEmail(ctx, {
    to: client.email, toName: client.name, kind: reminder ? "relance" : "facture", subject: reminder ? `Rappel : ${what} à régler` : `Votre ${credit ? "avoir" : "facture"} ${inv.number}`,
    body: credit
      ? `${hello}\n\nVotre avoir ${inv.number} est prêt : ${formatCents(Math.abs(owed))} en votre faveur.\n\nBien à vous,\n${ownerName}`
      : reminder
      ? `${hello}\n\nSauf erreur de ma part, je n'ai pas encore reçu votre ${what}, attendu le ${longDay(inv.dueOn)}. Si le paiement est parti, ne tenez pas compte de ce message.\n\nMerci d'avance,\n${ownerName}`
      : `${hello}\n\nVotre facture ${inv.number} est prête : ${what}, ${inv.status === "payee" ? "déjà payé" : inv.status === "annulee" ? "annulé" : `à régler avant le ${longDay(inv.dueOn)}`}.\n\nMerci,\n${ownerName}`,
    action: { label: credit ? "Voir l'avoir" : "Voir la facture", url: portalUrl(quote.token) }, invoiceId: id, eventId: inv.eventId,
  });
  return true;
}

export async function payInvoice(ctx: MutationCtx, id: Id<"invoices">, paid: { on: Day; by: NonNullable<Doc<"invoices">["paidBy"]> }, actor: Actor): Promise<void> {
  const inv = await must(ctx, id, "Cette facture");
  if (!isDay(paid.on)) throw fail("Indiquez la date du paiement.");
  if (paid.on > todayParis()) throw fail("La date du paiement est dans le futur.");
  const ref = inv.kind === "avoir" && inv.refInvoiceId ? await ctx.db.get(inv.refInvoiceId) : null;
  if (ref?.status === "emise") throw fail(`Cet avoir se déduit de la facture ${ref.number}, pas encore réglée : il n'y a rien à rembourser.`);
  if (inv.status === "prevue") await issueInvoice(ctx, id, actor);
  else if (inv.status !== "emise") throw fail(inv.status === "payee" ? "Cette facture est déjà réglée." : "Cette facture est annulée.");
  // un avoir sur une facture pas encore payée se déduit du paiement : les deux se règlent ensemble
  const credits = inv.kind === "avoir" ? [] : await openCredits(ctx, inv);
  for (const c of credits) await ctx.db.patch(c._id, { status: "payee", paidOn: paid.on, paidBy: paid.by, paidWithId: id });
  await ctx.db.patch(id, { status: "payee", paidOn: paid.on, paidBy: paid.by, ...(inv.kind === "avoir" ? { paidWithId: id } : {}) });
  const number = (await ctx.db.get(id))?.number ?? "";
  if (inv.kind === "acompte" || inv.kind === "solde") await tickTask(ctx, inv.eventId, inv.kind, true);
  await log(ctx, { kind: "paiement", text: `${KIND[inv.kind]} ${number} ${inv.kind === "avoir" ? "remboursé" : "reçu"}, ${formatCents(Math.abs(inv.amountCents + sumOf(credits)))}`, ...actor, eventId: inv.eventId, clientId: inv.clientId });
}

/** Un paiement saisi par erreur : la facture redevient à régler, avec les avoirs qui en avaient été déduits. */
export async function unpayInvoice(ctx: MutationCtx, id: Id<"invoices">, actor: Actor): Promise<void> {
  const inv = await must(ctx, id, "Cette facture");
  if (inv.status !== "payee") throw fail("Cette facture n'est pas marquée payée.");
  const host = inv.kind === "avoir" && inv.paidWithId && inv.paidWithId !== id ? await ctx.db.get(inv.paidWithId) : null;
  if (host?.status === "payee") throw fail(`Cet avoir a été déduit du paiement de la facture ${host.number}. Retirez plutôt ce paiement.`);
  const settled = inv.kind === "avoir" ? [] : (await eventInvoices(ctx, inv.eventId)).filter((i) => i.kind === "avoir" && i.status === "payee" && (i.paidWithId ? i.paidWithId === id : i.refInvoiceId === id && i.paidOn === inv.paidOn));
  for (const i of [inv, ...settled]) await ctx.db.patch(i._id, { status: "emise", paidOn: undefined, paidBy: undefined, paidWithId: undefined });
  if (inv.kind === "acompte" || inv.kind === "solde") await tickTask(ctx, inv.eventId, inv.kind, false);
  await log(ctx, { kind: "paiement", text: `Paiement de ${inv.number ?? "la facture"} retiré, saisi par erreur`, ...actor, eventId: inv.eventId, clientId: inv.clientId });
}

/** Ce qu'un avoir peut encore reprendre sur une facture. */
const creditable = (inv: Doc<"invoices">, all: readonly Doc<"invoices">[]): number => inv.amountCents + sumOf(all.filter((i) => i.kind === "avoir" && i.refInvoiceId === inv._id && i.status !== "annulee"));

/** Émet un avoir. S'il couvre tout ce qui restait dû sur une facture impayée, les deux s'annulent : il n'y a plus rien à régler. */
async function issueCredit(ctx: MutationCtx, inv: Doc<"invoices">, cents: number, label: string, actor: Actor): Promise<Id<"invoices">> {
  const open = await openCredits(ctx, inv);
  const today = todayParis();
  const id = await ctx.db.insert("invoices", { eventId: inv.eventId, quoteId: inv.quoteId, clientId: inv.clientId, vatMode: inv.vatMode, vatRateBp: inv.vatRateBp, kind: "avoir", status: "prevue", amountCents: -cents, label, refInvoiceId: inv._id, issueOn: today, dueOn: today });
  await issueInvoice(ctx, id, actor);
  // un avoir déjà remboursé reste dû par le client : la facture garde alors sa place
  if (inv.status === "emise" && cents === inv.amountCents + sumOf(open)) for (const i of [...open.map((h) => h._id), id, inv._id]) await ctx.db.patch(i, { status: "annulee" });
  return id;
}

/**
 * Corrige une facture émise par un avoir, total ou partiel. Un avoir total sur une facture impayée l'annule ; sinon il se déduit du
 * paiement à venir, ou se rembourse. `redo` prépare une nouvelle facture du même montant, avec les coordonnées à jour ; si l'ancienne
 * était payée, la nouvelle reprend son paiement : le client n'a rien à régler ni à recevoir.
 */
export async function creditInvoice(ctx: MutationCtx, id: Id<"invoices">, a: { cents: number; reason?: string; redo?: boolean }, actor: Actor): Promise<Id<"invoices">> {
  const inv = await must(ctx, id, "Cette facture");
  if (inv.kind === "avoir" || (inv.status !== "emise" && inv.status !== "payee")) throw fail("Un avoir corrige une facture déjà émise.");
  const left = creditable(inv, await eventInvoices(ctx, inv.eventId));
  if (!Number.isInteger(a.cents) || a.cents <= 0 || a.cents > left) throw fail(left > 0 ? `L'avoir doit être compris entre 0,01 € et ${formatCents(left)}.` : "Cette facture est déjà entièrement corrigée.");
  const today = todayParis();
  const creditId = await issueCredit(ctx, inv, a.cents, `Avoir sur la facture ${inv.number}${a.reason ? ` : ${a.reason}` : ""}`, actor);
  if (!a.redo) return creditId;
  const paid = inv.status === "payee";
  // impayée, elle part le lendemain matin : le temps de corriger la fiche du client
  const nextId = await ctx.db.insert("invoices", { eventId: inv.eventId, quoteId: inv.quoteId, clientId: inv.clientId, vatMode: inv.vatMode, vatRateBp: inv.vatRateBp, kind: inv.kind, status: "prevue", amountCents: a.cents, label: inv.label, issueOn: addDays(today, paid ? 0 : 1), dueOn: maxDay(inv.dueOn, addDays(today, 1)) });
  if (paid) {
    await issueInvoice(ctx, nextId, actor);
    for (const i of [creditId, nextId]) await ctx.db.patch(i, { status: "payee", paidOn: inv.paidOn, paidBy: inv.paidBy, ...(i === creditId ? { paidWithId: nextId } : {}) });
  }
  return creditId;
}

// ------------------------------------------------------------------------------------------------ commandes

type OrderLine = Doc<"orders">["lines"][number];
const orderTotal = (lines: readonly OrderLine[]): number => lines.reduce((a, l) => a + Math.round(l.qty * l.unitCents), 0);
const orderTitle = (lines: readonly OrderLine[]): string => lines.map((l) => (l.qty > 1 ? `${l.name} × ${formatQty(l.qty)}` : l.name)).join(", ").slice(0, 160);

async function createVendorOrder(ctx: MutationCtx, eventId: Id<"events">, neededOn: Day, vendorId: Id<"vendors">, lines: OrderLine[]): Promise<void> {
  await ctx.db.insert("orders", { number: await nextNumber(ctx, "commande"), vendorId, eventId, status: "a_envoyer", title: orderTitle(lines), lines, totalCents: orderTotal(lines), neededOn, auto: true });
}

/**
 * Les commandes automatiques suivent les nouvelles prestations. Une commande déjà envoyée repart « à envoyer » : le prestataire doit être
 * prévenu. Si rien ne change pour un prestataire, sa commande garde ce qu'Aïssa y a négocié, corrigé ou annulé.
 */
async function adjustOrders(ctx: MutationCtx, event: Doc<"events">, was: Costs, costs: Costs, date: Day): Promise<void> {
  const all = (await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()).filter((o) => o.status !== "annulee");
  // une commande ajoutée à la main (location de matériel) suit seulement la date
  if (date !== event.date) for (const o of all) if (!o.auto && o.neededOn && o.status !== "facture" && o.status !== "payee") await ctx.db.patch(o._id, { neededOn: addDays(o.neededOn, daysBetween(event.date, date)), ...(o.status === "a_envoyer" ? {} : { status: "a_envoyer" as const, changed: true, sentAt: undefined, confirmedAt: undefined }) });
  const orders = all.filter((o) => o.auto);
  const linesOf = (c: Costs) => new Map(c.vendors.map((v) => [v.vendorId, v.leaves.map((l): OrderLine => ({ name: l.name, qty: l.qty, unitCents: l.costCents }))]));
  const [had, wanted] = [linesOf(was), linesOf(costs)];
  const moved = date !== event.date;
  const shift = (o: Doc<"orders">): Day => (o.neededOn ? addDays(o.neededOn, daysBetween(event.date, date)) : date);
  const again = (o: Doc<"orders">) => ({ changed: o.status !== "a_envoyer" || o.changed, status: "a_envoyer" as const, sentAt: undefined, confirmedAt: undefined });
  for (const vendorId of new Set([...wanted.keys(), ...orders.map((o) => o.vendorId as string)])) {
    const mine = orders.filter((o) => o.vendorId === vendorId);
    const open = mine.find((o) => o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee");
    const closed = mine.filter((o) => o !== open && (o.status === "facture" || o.status === "payee"));
    if (moved) for (const o of closed) await ctx.db.patch(o._id, { neededOn: shift(o), changed: true });
    const before = had.get(vendorId) ?? [];
    if (same(before, wanted.get(vendorId) ?? [])) {
      if (open && moved) await ctx.db.patch(open._id, { neededOn: shift(open), ...again(open) });
      continue;
    }
    // ce qui est déjà facturé ne se recommande pas : seul le supplément fait l'objet d'une commande
    const extra = orderTotal(wanted.get(vendorId) ?? []) - closed.reduce((a, o) => a + o.totalCents, 0);
    // un prix négocié sur la commande reste, tant que celui de la prestation n'a pas changé ; une ligne ajoutée à la main aussi
    const kept = (l: OrderLine): OrderLine => {
      const mineNow = open?.lines.find((x) => x.name === l.name);
      return mineNow && before.some((x) => x.name === l.name && x.unitCents === l.unitCents) ? { ...l, unitCents: mineNow.unitCents } : l;
    };
    const added = (open?.lines ?? []).filter((l) => !before.some((x) => x.name === l.name) && !(wanted.get(vendorId) ?? []).some((x) => x.name === l.name));
    const fresh = (wanted.get(vendorId) ?? []).map(kept);
    const lines = !closed.length ? (fresh.length ? [...fresh, ...added] : []) : extra > 0 ? [{ name: "Complément de prestation", qty: 1, unitCents: extra }] : [];
    if (!open) {
      if (lines.length) await createVendorOrder(ctx, event._id, date, vendorId as Id<"vendors">, lines);
      continue;
    }
    if (lines.length === 0) {
      await ctx.db.patch(open._id, { status: "annulee", changed: open.status !== "a_envoyer" || open.changed });
      continue;
    }
    if (!same(open.lines, lines) || moved) await ctx.db.patch(open._id, { lines, totalCents: orderTotal(lines), title: orderTitle(lines), ...(moved ? { neededOn: shift(open) } : {}), ...again(open) });
  }
}

// ------------------------------------------------------------------------------------------------ modification après signature

export { amendmentChanges };

/** Le client accepte la modification : prestations, solde, commandes et préparation suivent. */
export async function acceptAmendment(ctx: MutationCtx, id: Id<"amendments">, sig: SignatureInput, actor: Actor): Promise<void> {
  const a = await must(ctx, id, "Cette modification");
  if (a.status !== "envoye" && !(a.status === "brouillon" && sig.way === "papier")) throw fail("Cette modification n'attend plus de réponse.");
  const event = await must(ctx, a.eventId, "Cet événement");
  if (event.status !== "confirme") throw fail("Cet événement ne peut plus être modifié.");
  if (event.totalCents !== a.before.totalCents || event.date !== a.before.date || event.guests !== a.before.guests || event.discountCents !== a.before.discountCents || !same(event.lines, a.before.lines)) throw fail("Le dossier a changé depuis. Préparez une nouvelle modification.");
  const hours = hoursAfter(event, a);
  const moved = a.after.date !== event.date;
  if (moved && a.after.date < todayParis()) throw fail("La nouvelle date est passée. Préparez une nouvelle modification.");
  if (moved || hours.startTime !== event.startTime || hours.endTime !== event.endTime) await assertFree(ctx, { date: a.after.date, venue: event.venue, ...hours, exceptEventId: event._id });
  const at = Date.now();
  if (sig.at !== undefined && sig.at > at) throw fail("La date de signature est dans le futur.");
  await ctx.db.patch(id, { status: "accepte", decidedAt: at, signature: { ...sig, at: sig.at ?? at, hash: await amendmentHash(a) } });
  const items = await catalogMap(ctx);
  const lines = refreshCosts(freezeLines(a.after.lines, items, [...event.lines, ...a.after.lines]), items, event.lines);
  const costs = costsOf(lines, items);
  await ctx.db.patch(event._id, {
    lines, discountCents: a.after.discountCents, totalCents: a.after.totalCents, guests: a.after.guests, date: a.after.date, ...hours, planned: plannedOf(costs),
    // le nombre annoncé par le client reste à traiter tant qu'une modification n'en tient pas compte
    ...(a.after.guests !== event.guests || event.choices.guests === a.after.guests ? { choices: { ...event.choices, guests: undefined, guestsConfirmedAt: at } } : {}),
  });
  if (a.after.guests !== event.guests || event.choices.guests === a.after.guests) await tickTask(ctx, event._id, "invites", true);
  // une autre proposition partait de l'ancien dossier : elle ne peut plus être acceptée
  for (const o of await ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()) if (o._id !== id && o.status === "envoye") await ctx.db.patch(o._id, { status: "annule", decidedAt: at });
  if (moved) await shiftDates(ctx, event, a.after.date);
  await adjustOrders(ctx, event, costsOf(event.lines, items), costs, a.after.date);
  await adjustInvoices(ctx, event._id, a, actor);
  await log(ctx, { kind: "modification", text: `Modification ${a.number} acceptée par ${sig.name}, ${formatCents(a.diffCents, { sign: true })}`, ...actor, eventId: event._id, quoteId: a.quoteId, clientId: event.clientId });
  const s = await settingsOf(ctx);
  if (sig.way === "en_ligne" && s.email) await queueEmail(ctx, { to: s.email, kind: "alerte", subject: `${sig.name} a accepté la modification ${a.number}`, body: `${event.name}, ${longDay(a.after.date)}.\nDifférence : ${formatCents(a.diffCents, { sign: true })}. Nouveau total : ${formatCents(a.after.totalCents)}.\n\nLe solde et les commandes sont ajustés dans le hub.`, action: { label: "Ouvrir le dossier", url: `${process.env.APP_URL ?? ""}/evenements/${event._id}` }, eventId: event._id });
}

async function shiftDates(ctx: MutationCtx, event: Doc<"events">, date: Day): Promise<void> {
  const s = await settingsOf(ctx);
  const quote = event.quoteId ? await ctx.db.get(event.quoteId) : null;
  const today = todayParis();
  for (const t of await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()) {
    const step = s.checklist.find((c) => c.key === t.key);
    if (t.doneAt === undefined) await ctx.db.patch(t._id, { dueOn: maxDay(step ? addDays(date, step.offsetDays) : addDays(t.dueOn, daysBetween(event.date, date)), today) });
  }
  for (const i of await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()) {
    if (i.kind !== "solde" || i.status !== "prevue") continue;
    const dueOn = maxDay(addDays(date, -(quote?.balanceDays ?? s.balanceDays)), today);
    await ctx.db.patch(i._id, { dueOn, issueOn: maxDay(addDays(dueOn, -15), today) });
  }
}

/**
 * La différence va sur ce qui n'est pas encore émis. Le reste : facture de complément à la hausse ; à la baisse, un avoir par facture
 * touchée, d'abord sur celles à régler (il s'en déduit), puis sur celles payées (il se rembourse), jamais plus que leur montant.
 */
async function adjustInvoices(ctx: MutationCtx, eventId: Id<"events">, a: Doc<"amendments">, actor: Actor): Promise<void> {
  if (a.diffCents === 0) return;
  const all = [...(await eventInvoices(ctx, eventId))].reverse();
  const planned = all.filter((i) => i.status === "prevue").sort((x, y) => Number(y.kind === "solde") - Number(x.kind === "solde"));
  const [quote, event] = await Promise.all([must(ctx, a.quoteId, "Ce devis"), must(ctx, eventId, "Cet événement")]);
  const today = todayParis();
  const why = `suite à la modification ${a.number}, ${event.name}`;
  const issued: Id<"invoices">[] = [];
  const free = async (kind: "complement" | "avoir", amountCents: number) => {
    const id = await ctx.db.insert("invoices", { kind, status: "prevue", eventId, quoteId: a.quoteId, clientId: quote.clientId, amountCents, vatMode: quote.vatMode, vatRateBp: quote.vatRateBp, label: `${KIND[kind]} ${why}`, issueOn: today, dueOn: maxDay(minDay(addDays(today, 7), event.date), today) });
    await issueInvoice(ctx, id, actor);
    issued.push(id);
  };
  if (a.diffCents > 0) {
    if (planned[0]?.kind === "solde") await ctx.db.patch(planned[0]._id, { amountCents: planned[0].amountCents + a.diffCents });
    else await free("complement", a.diffCents);
  } else {
    let left = -a.diffCents;
    for (const i of planned) {
      const cut = Math.min(left, i.amountCents);
      if (cut <= 0) continue;
      left -= cut;
      await ctx.db.patch(i._id, cut === i.amountCents ? { status: "annulee", amountCents: 0 } : { amountCents: i.amountCents - cut });
      if (cut === i.amountCents && (i.kind === "solde" || i.kind === "acompte")) await tickTask(ctx, eventId, i.kind, true);
    }
    for (const status of ["emise", "payee"] as const)
      for (const i of all.filter((x) => x.kind !== "avoir" && x.status === status)) {
        const cut = Math.min(left, creditable(i, all));
        if (cut <= 0) continue;
        left -= cut;
        issued.push(await issueCredit(ctx, i, cut, `Avoir ${why}`, actor));
        if (status === "emise" && (await ctx.db.get(i._id))?.status === "annulee" && (i.kind === "solde" || i.kind === "acompte")) await tickTask(ctx, eventId, i.kind, true);
      }
    // plus de baisse que de factures : seulement si des avoirs libres ont déjà tout repris
    if (left > 0) await free("avoir", -left);
  }
  if (actor.by === "client") for (const id of issued) await emailInvoice(ctx, id, false);
}

// ------------------------------------------------------------------------------------------------ annulation

/** L'événement est annulé : la date se libère, rien de prévu n'est facturé, et un avoir annule chaque facture émise et non réglée. */
export async function cancelEvent(ctx: MutationCtx, eventId: Id<"events">, reason: string | undefined, actor: Actor): Promise<void> {
  const event = await must(ctx, eventId, "Cet événement");
  if (event.status === "annule") throw fail("Cet événement est déjà annulé.");
  if (event.status === "termine") throw fail("Cet événement est terminé.");
  await ctx.db.patch(eventId, { status: "annule", cancelledAt: Date.now(), cancelReason: reason });
  for (const i of await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) {
    if (i.status === "prevue") await ctx.db.patch(i._id, { status: "annulee" });
    else if (i.status === "emise" && i.kind !== "avoir") {
      const credits = await openCredits(ctx, i);
      const owed = i.amountCents + sumOf(credits);
      if (owed < 0) continue; // plus d'avoirs que de dû : il reste un remboursement à faire
      for (const c of credits) await ctx.db.patch(c._id, { status: "annulee" });
      await ctx.db.patch(i._id, { status: "annulee" });
      if (owed === 0) continue;
      const id = await ctx.db.insert("invoices", { kind: "avoir", status: "prevue", eventId, quoteId: i.quoteId, clientId: i.clientId, amountCents: -owed, vatMode: i.vatMode, vatRateBp: i.vatRateBp, label: `Annulation de la facture ${i.number}`, refInvoiceId: i._id, issueOn: todayParis(), dueOn: todayParis() });
      await issueInvoice(ctx, id, actor);
      await ctx.db.patch(id, { status: "annulee" });
    }
  }
  for (const o of await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) if (o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee") await ctx.db.patch(o._id, { status: "annulee", changed: o.status !== "a_envoyer" || o.changed });
  for (const a of await ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) if (a.status === "envoye" || a.status === "brouillon") await ctx.db.patch(a._id, { status: "annule", decidedAt: Date.now() });
  const quote = event.quoteId ? await ctx.db.get(event.quoteId) : null;
  if (quote && quote.status !== "signe") {
    await ctx.db.patch(quote._id, { status: "annule", updatedAt: Date.now() });
    const request = quote.requestId ? await ctx.db.get(quote.requestId) : null;
    if (request?.status === "devis" && request.quoteId === quote._id) await ctx.db.patch(request._id, { status: "repondu" });
  }
  await log(ctx, { kind: "annulation", text: `${event.name}, prévu le ${shortDay(event.date)}, annulé`, ...actor, eventId, clientId: event.clientId });
}

export type { CatalogLike };
