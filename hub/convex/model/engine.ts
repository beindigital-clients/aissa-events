/**
 * Le cœur du hub : ce qui se passe quand un client signe, quand une modification est acceptée, quand une facture est émise. Tous les
 * écrans et l'espace client passent par ici, pour que le devis, l'événement, les factures et les commandes restent d'accord.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { costsOf, diffLines, linesTotal, type CatalogLike, type Costs } from "../../shared/catalog";
import { addDays, longDay, shortDay, type Day } from "../../shared/dates";
import { formatCents, formatQty, share } from "../../shared/money";
import { sha256Hex } from "../lib/authCore";
import { fail } from "../lib/functions";
import { assertFree, catalogMap, log, must, nextNumber, todayParis } from "./core";
import { canEmail, portalUrl, queueEmail } from "./mail";
import { companyOf, settingsOf } from "./settings";

type Signature = NonNullable<Doc<"quotes">["signature"]>;
export type Actor = { by: "equipe" | "client" | "systeme"; userId?: Id<"users"> };

/** Total TTC d'un devis, remise déduite. */
export const quoteTotal = (q: { lines: Doc<"quotes">["lines"]; discountCents: number }): number => linesTotal(q.lines) - q.discountCents;
const maxDay = (a: Day, b: Day): Day => (a > b ? a : b);
const minDay = (a: Day, b: Day): Day => (a < b ? a : b);

/** Empreinte de ce que le client a lu : prestations, prix, date et contrat. */
export const quoteHash = (q: Doc<"quotes">): Promise<string> =>
  sha256Hex(JSON.stringify([q.number, q.eventName, q.eventDate, q.startTime ?? "", q.endTime ?? "", q.guests, q.venue, q.venueAddress ?? "", q.lines.map((l) => [l.name, l.description ?? "", l.qty, l.priceCents]), q.discountCents, q.totalCents, q.vatMode, q.vatRateBp, q.depositPct, q.balanceDays, q.cautionCents, q.clauses.map((c) => [c.title, c.body]), q.company]));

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

// ------------------------------------------------------------------------------------------------ signature

/** Le client accepte le devis et le contrat : événement confirmé, factures, commandes et liste de préparation créés d'un coup. */
export async function signQuote(ctx: MutationCtx, quoteId: Id<"quotes">, sig: Omit<Signature, "at" | "hash">, actor: Actor): Promise<Id<"events">> {
  const q = await must(ctx, quoteId, "Ce devis");
  const today = todayParis();
  if (q.status === "signe") throw fail("Ce devis est déjà signé.");
  if (q.status !== "envoye" && sig.way === "en_ligne") throw fail("Ce devis ne peut plus être signé. Contactez Aïssa Events.");
  if (q.status !== "envoye" && q.status !== "brouillon") throw fail("Ce devis ne peut plus être signé.");
  if (q.lines.length === 0) throw fail("Ajoutez au moins une prestation avant de faire signer ce devis.");
  if (q.eventDate < today) throw fail("La date de l'événement est passée.");
  if (sig.way === "en_ligne" && q.validUntil < today) throw fail("Ce devis n'est plus valable. Demandez-en un nouveau à Aïssa Events.");
  await assertFree(ctx, { date: q.eventDate, venue: q.venue, startTime: q.startTime, endTime: q.endTime, exceptEventId: q.eventId });

  const at = Date.now();
  await ctx.db.patch(quoteId, { status: "signe", signature: { ...sig, at, hash: await quoteHash(q) }, updatedAt: at });
  const eventId = await ensureOption(ctx, q);
  const items = await catalogMap(ctx);
  const costs = costsOf(q.lines, items);
  await ctx.db.patch(eventId, { status: "confirme", planned: plannedOf(costs) });

  await createInvoices(ctx, q, eventId, actor);
  for (const v of costs.vendors) if (v.cents > 0) await createVendorOrder(ctx, eventId, q.eventDate, v.vendorId as Id<"vendors">, v.leaves.map((l) => ({ name: l.name, qty: l.qty, unitCents: l.costCents })));
  await createPreparation(ctx, eventId, q.eventDate);

  const request = q.requestId ? await ctx.db.get(q.requestId) : null;
  if (request) await ctx.db.patch(request._id, { status: "gagne", eventId });
  const client = await ctx.db.get(q.clientId);
  await log(ctx, { kind: "signature", text: `Devis ${q.number} signé par ${sig.name}${sig.way === "papier" ? ", sur papier" : ""}`, ...actor, eventId, quoteId, clientId: q.clientId });
  if (sig.way === "en_ligne") {
    if (canEmail(client)) await queueEmail(ctx, { to: client.email, toName: client.name, kind: "signature", subject: `Votre réservation du ${longDay(q.eventDate)}`, body: `Bonjour ${client.contactName ?? client.name},\n\nVotre devis ${q.number} est signé. La date du ${longDay(q.eventDate)} sera bloquée à la réception de l'acompte de ${formatCents(share(q.totalCents, q.depositPct))}.\n\nVotre espace client réunit votre devis, votre contrat et vos factures.`, action: { label: "Ouvrir mon espace client", url: portalUrl(q.token) }, quoteId, eventId });
    const s = await settingsOf(ctx);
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
  const client = await must(ctx, inv.clientId, "Ce client");
  const number = await nextNumber(ctx, "facture");
  const s = await settingsOf(ctx);
  await ctx.db.patch(id, {
    number, status: "emise", issuedAt: Date.now(), issueOn: today, dueOn: maxDay(inv.dueOn, today), company: companyOf(s),
    clientSnapshot: { name: client.name, address: client.address ?? "", email: client.email ?? "", siret: client.siret ?? "" },
  });
  await log(ctx, { kind: "facture", text: `${KIND[inv.kind]} ${number} émis, ${formatCents(inv.amountCents)}`, ...actor, eventId: inv.eventId, clientId: inv.clientId });
}

/** Une facture émise part au client, avec le lien de son espace. */
export async function emailInvoice(ctx: MutationCtx, id: Id<"invoices">, reminder: boolean): Promise<boolean> {
  const inv = await must(ctx, id, "Cette facture");
  const [client, quote] = await Promise.all([ctx.db.get(inv.clientId), ctx.db.get(inv.quoteId)]);
  if (!canEmail(client) || !quote || !inv.number) return false;
  const hello = `Bonjour ${client.contactName ?? client.name},`;
  const what = `${KIND[inv.kind].toLowerCase()} de ${formatCents(inv.amountCents)}`;
  await queueEmail(ctx, {
    to: client.email, toName: client.name, kind: reminder ? "relance" : "facture", subject: reminder ? `Rappel : ${what} à régler` : `Votre facture ${inv.number}`,
    body: reminder
      ? `${hello}\n\nSauf erreur de ma part, je n'ai pas encore reçu votre ${what}, attendu le ${longDay(inv.dueOn)}. Si le paiement est parti, ne tenez pas compte de ce message.\n\nMerci d'avance,\nAïssa`
      : `${hello}\n\nVotre facture ${inv.number} est prête : ${what}, à régler avant le ${longDay(inv.dueOn)}.\n\nMerci,\nAïssa`,
    action: { label: "Voir la facture", url: portalUrl(quote.token) }, invoiceId: id, eventId: inv.eventId,
  });
  return true;
}

export async function payInvoice(ctx: MutationCtx, id: Id<"invoices">, paid: { on: Day; by: NonNullable<Doc<"invoices">["paidBy"]> }, actor: Actor): Promise<void> {
  const inv = await must(ctx, id, "Cette facture");
  if (inv.status === "prevue") await issueInvoice(ctx, id, actor);
  else if (inv.status !== "emise") throw fail("Cette facture est déjà réglée.");
  if (paid.on > todayParis()) throw fail("La date du paiement est dans le futur.");
  await ctx.db.patch(id, { status: "payee", paidOn: paid.on, paidBy: paid.by });
  const number = (await ctx.db.get(id))?.number ?? "";
  if (inv.kind === "acompte" || inv.kind === "solde") await tickTask(ctx, inv.eventId, inv.kind, true);
  await log(ctx, { kind: "paiement", text: `${KIND[inv.kind]} ${number} ${inv.kind === "avoir" ? "remboursé" : "reçu"}, ${formatCents(Math.abs(inv.amountCents))}`, ...actor, eventId: inv.eventId, clientId: inv.clientId });
}

// ------------------------------------------------------------------------------------------------ commandes

type OrderLine = Doc<"orders">["lines"][number];
const orderTotal = (lines: readonly OrderLine[]): number => lines.reduce((a, l) => a + Math.round(l.qty * l.unitCents), 0);
const orderTitle = (lines: readonly OrderLine[]): string => lines.map((l) => (l.qty > 1 ? `${l.name} × ${formatQty(l.qty)}` : l.name)).join(", ").slice(0, 160);

async function createVendorOrder(ctx: MutationCtx, eventId: Id<"events">, neededOn: Day, vendorId: Id<"vendors">, lines: OrderLine[]): Promise<void> {
  await ctx.db.insert("orders", { number: await nextNumber(ctx, "commande"), vendorId, eventId, status: "a_envoyer", title: orderTitle(lines), lines, totalCents: orderTotal(lines), neededOn, auto: true });
}

/** Les commandes automatiques suivent les nouvelles prestations. Une commande déjà envoyée repart « à envoyer » : le prestataire doit être prévenu. */
async function adjustOrders(ctx: MutationCtx, event: Doc<"events">, costs: Costs, date: Day): Promise<void> {
  const orders = (await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()).filter((o) => o.auto && o.status !== "annulee");
  const wanted = new Map(costs.vendors.filter((v) => v.cents > 0).map((v) => [v.vendorId, v.leaves.map((l): OrderLine => ({ name: l.name, qty: l.qty, unitCents: l.costCents }))]));
  for (const vendorId of new Set([...wanted.keys(), ...orders.map((o) => o.vendorId as string)])) {
    const mine = orders.filter((o) => o.vendorId === vendorId);
    const open = mine.find((o) => o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee");
    const closed = mine.filter((o) => o !== open && (o.status === "facture" || o.status === "payee"));
    const lines = wanted.get(vendorId) ?? [];
    if (!open) {
      // tout est déjà facturé : seul un supplément donne une nouvelle commande
      const extra = orderTotal(lines) - closed.reduce((a, o) => a + o.totalCents, 0);
      if (lines.length && extra > 0 && closed.length) await ctx.db.insert("orders", { number: await nextNumber(ctx, "commande"), vendorId: vendorId as Id<"vendors">, eventId: event._id, status: "a_envoyer", title: "Complément de prestation", lines: [{ name: "Complément de prestation", qty: 1, unitCents: extra }], totalCents: extra, neededOn: date, auto: true });
      else if (lines.length && !closed.length) await createVendorOrder(ctx, event._id, date, vendorId as Id<"vendors">, lines);
      continue;
    }
    if (lines.length === 0) {
      await ctx.db.patch(open._id, { status: "annulee" });
      continue;
    }
    const same = JSON.stringify(open.lines) === JSON.stringify(lines) && open.neededOn === date;
    if (!same) await ctx.db.patch(open._id, { lines, totalCents: orderTotal(lines), title: orderTitle(lines), neededOn: date, changed: open.status !== "a_envoyer" || open.changed, status: "a_envoyer", sentAt: undefined, confirmedAt: undefined });
  }
}

// ------------------------------------------------------------------------------------------------ modification après signature

export const amendmentChanges = (a: Pick<Doc<"amendments">, "before" | "after">) => {
  const rows = diffLines(a.before.lines, a.after.lines, (c) => formatCents(c), formatQty);
  const other: { label: string; before: string; after: string }[] = [];
  if (a.before.guests !== a.after.guests) other.push({ label: "Nombre d'invités", before: String(a.before.guests), after: String(a.after.guests) });
  if (a.before.date !== a.after.date) other.push({ label: "Date", before: longDay(a.before.date), after: longDay(a.after.date) });
  if (a.before.discountCents !== a.after.discountCents) other.push({ label: "Remise", before: formatCents(a.before.discountCents), after: formatCents(a.after.discountCents) });
  return { rows, other };
};

/** Le client accepte la modification : prestations, solde, commandes et préparation suivent. */
export async function acceptAmendment(ctx: MutationCtx, id: Id<"amendments">, sig: Omit<Signature, "at" | "hash">, actor: Actor): Promise<void> {
  const a = await must(ctx, id, "Cette modification");
  if (a.status !== "envoye" && !(a.status === "brouillon" && sig.way === "papier")) throw fail("Cette modification n'attend plus de réponse.");
  const event = await must(ctx, a.eventId, "Cet événement");
  if (event.status !== "confirme") throw fail("Cet événement ne peut plus être modifié.");
  if (event.totalCents !== a.before.totalCents || event.date !== a.before.date) throw fail("Le dossier a changé depuis. Préparez une nouvelle modification.");
  if (a.after.date !== event.date) await assertFree(ctx, { date: a.after.date, venue: event.venue, startTime: event.startTime, endTime: event.endTime, exceptEventId: event._id });
  const at = Date.now();
  await ctx.db.patch(id, { status: "accepte", decidedAt: at, signature: { ...sig, at, hash: await sha256Hex(JSON.stringify([a.number, a.before, a.after])) } });
  const costs = costsOf(a.after.lines, await catalogMap(ctx));
  await ctx.db.patch(event._id, {
    lines: a.after.lines, discountCents: a.after.discountCents, totalCents: a.after.totalCents, guests: a.after.guests, date: a.after.date, planned: plannedOf(costs),
    choices: { ...event.choices, ...(a.after.guests !== event.guests || event.choices.guests !== undefined ? { guests: undefined, guestsConfirmedAt: at } : {}) },
  });
  if (a.after.date !== event.date) await shiftDates(ctx, event, a.after.date);
  await adjustOrders(ctx, event, costs, a.after.date);
  await adjustInvoices(ctx, event._id, a, actor);
  await log(ctx, { kind: "modification", text: `Modification ${a.number} acceptée par ${sig.name}, ${formatCents(a.diffCents, { sign: true })}`, ...actor, eventId: event._id, quoteId: a.quoteId, clientId: event.clientId });
}

async function shiftDates(ctx: MutationCtx, event: Doc<"events">, date: Day): Promise<void> {
  const s = await settingsOf(ctx);
  const quote = event.quoteId ? await ctx.db.get(event.quoteId) : null;
  const today = todayParis();
  for (const t of await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()) {
    const step = s.checklist.find((c) => c.key === t.key);
    if (step && t.doneAt === undefined) await ctx.db.patch(t._id, { dueOn: maxDay(addDays(date, step.offsetDays), today) });
  }
  for (const i of await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", event._id)).collect()) {
    if (i.kind !== "solde" || i.status !== "prevue") continue;
    const dueOn = maxDay(addDays(date, -(quote?.balanceDays ?? s.balanceDays)), today);
    await ctx.db.patch(i._id, { dueOn, issueOn: maxDay(addDays(dueOn, -15), today) });
  }
}

/** La différence va sur le solde s'il n'est pas encore émis. Sinon : facture de complément, ou avoir. */
async function adjustInvoices(ctx: MutationCtx, eventId: Id<"events">, a: Doc<"amendments">, actor: Actor): Promise<void> {
  let diff = a.diffCents;
  if (diff === 0) return;
  const all = await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect();
  const planned = all.find((i) => i.kind === "solde" && i.status === "prevue");
  if (planned) {
    const next = planned.amountCents + diff;
    if (next > 0) {
      await ctx.db.patch(planned._id, { amountCents: next });
      return;
    }
    await ctx.db.patch(planned._id, { status: "annulee", amountCents: 0 });
    diff = next;
    if (diff === 0) return;
  }
  const quote = await must(ctx, a.quoteId, "Ce devis");
  const event = await must(ctx, eventId, "Cet événement");
  const today = todayParis();
  const ref = [...all].reverse().find((i) => i.status === "payee" || i.status === "emise");
  const id = await ctx.db.insert("invoices", {
    kind: diff > 0 ? "complement" : "avoir", status: "prevue", eventId, quoteId: a.quoteId, clientId: quote.clientId, amountCents: diff, vatMode: quote.vatMode, vatRateBp: quote.vatRateBp,
    label: `${diff > 0 ? "Complément" : "Avoir"} suite à la modification ${a.number}, ${event.name}`, refInvoiceId: diff < 0 ? ref?._id : undefined, issueOn: today, dueOn: maxDay(minDay(addDays(today, 7), event.date), today),
  });
  await issueInvoice(ctx, id, actor);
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
      const id = await ctx.db.insert("invoices", { kind: "avoir", status: "prevue", eventId, quoteId: i.quoteId, clientId: i.clientId, amountCents: -i.amountCents, vatMode: i.vatMode, vatRateBp: i.vatRateBp, label: `Annulation de la facture ${i.number}`, refInvoiceId: i._id, issueOn: todayParis(), dueOn: todayParis() });
      await issueInvoice(ctx, id, actor);
      await ctx.db.patch(id, { status: "annulee" });
      await ctx.db.patch(i._id, { status: "annulee" });
    }
  }
  for (const o of await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) if (o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee") await ctx.db.patch(o._id, { status: "annulee", changed: o.status !== "a_envoyer" });
  for (const a of await ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect()) if (a.status === "envoye" || a.status === "brouillon") await ctx.db.patch(a._id, { status: "annule", decidedAt: Date.now() });
  const quote = event.quoteId ? await ctx.db.get(event.quoteId) : null;
  if (quote && quote.status !== "signe") await ctx.db.patch(quote._id, { status: "annule", updatedAt: Date.now() });
  await log(ctx, { kind: "annulation", text: `${event.name}, prévu le ${shortDay(event.date)}, annulé`, ...actor, eventId, clientId: event.clientId });
}

export type { CatalogLike };
