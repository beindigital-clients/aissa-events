/** Le dossier complet d'un événement, et les calculs que l'accueil, le dossier et les finances partagent. */
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { costsOf, stockNeeds, type CatalogLike } from "../../shared/catalog";
import { owedOf } from "../../shared/finances";
import { ROOMS } from "../../shared/labels";
import { daysBetween, longDay, shortDay, type Day } from "../../shared/dates";
import { formatCents, toHt } from "../../shared/money";

export interface Dossier {
  event: Doc<"events">;
  client: Doc<"clients"> | null;
  quote: Doc<"quotes"> | null;
  amendments: Doc<"amendments">[];
  invoices: Doc<"invoices">[];
  orders: Doc<"orders">[];
  tasks: Doc<"tasks">[];
  inventories: Doc<"inventories">[];
  expenses: Doc<"expenses">[];
}

export async function loadDossier(ctx: QueryCtx | MutationCtx, event: Doc<"events">): Promise<Dossier> {
  const eventId = event._id;
  const [client, quote, amendments, invoices, orders, tasks, inventories, expenses] = await Promise.all([
    event.clientId ? ctx.db.get(event.clientId) : null,
    event.quoteId ? ctx.db.get(event.quoteId) : null,
    ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
    ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
    ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
    ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
    ctx.db.query("inventories").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
    ctx.db.query("expenses").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(),
  ]);
  return { event, client, quote, amendments, invoices, orders, tasks, inventories, expenses };
}

// ------------------------------------------------------------------------------------------------ coût réel

export interface CostRow {
  key: string;
  kind: "prestataire" | "interne" | "depense" | "retenue";
  vendorId?: string;
  expenseId?: string;
  label?: string;
  plannedCents: number;
  /** Montant réel s'il est connu, sinon le montant prévu. */
  realCents: number;
  /** Vrai quand la facture est reçue ou que le coût est certain. */
  known: boolean;
}
export interface Bilan {
  rows: CostRow[];
  salesHtCents: number;
  plannedCents: number;
  realCents: number;
  plannedMarginCents: number;
  realMarginCents: number;
  /** Nombre de factures de prestataires encore attendues. */
  waiting: number;
}

const orderReal = (o: Doc<"orders">): number => o.invoice?.cents ?? o.totalCents;

/** Marge prévue à la signature et marge réelle, hors taxes. */
export function bilanOf(d: Pick<Dossier, "event" | "quote" | "orders" | "expenses">, items: ReadonlyMap<string, CatalogLike>): Bilan {
  const planned = d.event.planned ?? (() => { const c = costsOf(d.event.lines, items); return { vendors: c.vendors, internalCents: c.internalCents }; })();
  const orders = d.orders.filter((o) => o.status !== "annulee");
  const rows: CostRow[] = [];
  for (const vendorId of new Set<string>([...planned.vendors.map((v) => v.vendorId as string), ...orders.map((o) => o.vendorId as string)])) {
    const mine = orders.filter((o) => o.vendorId === vendorId);
    const plan = planned.vendors.find((v) => v.vendorId === vendorId)?.cents ?? 0;
    // toutes ses commandes annulées : ce prestataire ne coûtera rien, aucune facture n'est attendue
    const dropped = !mine.length && d.orders.some((o) => o.vendorId === vendorId);
    const known = dropped || (mine.length > 0 && mine.every((o) => o.status === "facture" || o.status === "payee"));
    rows.push({ key: vendorId, kind: "prestataire", vendorId, plannedCents: plan, realCents: mine.length || dropped ? mine.reduce((a, o) => a + orderReal(o), 0) : plan, known });
  }
  if (planned.internalCents > 0) rows.push({ key: "interne", kind: "interne", plannedCents: planned.internalCents, realCents: planned.internalCents, known: true });
  for (const e of d.expenses) rows.push({ key: e._id, kind: "depense", expenseId: e._id, label: e.label, plannedCents: 0, realCents: e.cents, known: true });
  if (d.event.caution.keptCents > 0) rows.push({ key: "retenue", kind: "retenue", plannedCents: 0, realCents: -d.event.caution.keptCents, known: true });
  const vat = { mode: d.quote?.vatMode ?? "assujetti", rateBp: d.quote?.vatRateBp ?? 2000 } as const;
  const salesHtCents = toHt(d.event.totalCents, vat);
  const plannedCents = rows.reduce((a, r) => a + r.plannedCents, 0);
  const realCents = rows.reduce((a, r) => a + r.realCents, 0);
  return { rows, salesHtCents, plannedCents, realCents, plannedMarginCents: salesHtCents - plannedCents, realMarginCents: salesHtCents - realCents, waiting: rows.filter((r) => !r.known).length };
}

// ------------------------------------------------------------------------------------------------ états des lieux

export const inventoryOf = (d: Pick<Dossier, "inventories">, phase: "entree" | "sortie"): Doc<"inventories"> | null => d.inventories.find((i) => i.phase === phase) ?? null;
export const problems = (i: Doc<"inventories"> | null) => (i?.rooms ?? []).filter((r) => r.state === "probleme");
/** Retenue proposée sur la caution : le coût des dégâts constatés au départ, sans dépasser la caution. */
export const suggestedKeep = (d: Pick<Dossier, "event" | "inventories">): number => Math.min(d.event.caution.cents, problems(inventoryOf(d, "sortie")).reduce((a, r) => a + (r.costCents ?? 0), 0));

// ------------------------------------------------------------------------------------------------ à faire maintenant

export type NextAction = {
  kind: "signature" | "option" | "modification" | "invites" | "facture" | "assurance_verifier" | "assurance_demander" | "caution_recevoir" | "caution_rendre" | "etat_sortie" | "bilan" | "tache" | "commande";
  title: string;
  detail: string;
  button: string;
  /** 0 : urgent. Plus le nombre est grand, moins c'est pressé. */
  rank: number;
  invoiceId?: string;
  orderId?: string;
  taskId?: string;
  amendmentId?: string;
};

/** Ce qui reste à faire pour un événement, du plus urgent au moins pressé. */
export function nextActions(d: Dossier, today: Day): NextAction[] {
  const { event: e } = d;
  if (e.kind !== "evenement") return [];
  const who = d.client?.name ?? "Le client";
  const out: NextAction[] = [];
  const left = daysBetween(today, e.date);
  const atHome = e.venue === "espace";
  const owed = (i: Doc<"invoices">) => owedOf(i, d.invoices);
  const late = (i: Doc<"invoices">) => i.dueOn < today && owed(i) > 0;
  const kindName = { acompte: "Acompte", solde: "Solde", complement: "Complément", avoir: "Avoir" };

  if (e.status === "option") {
    if (d.quote?.status === "envoye") {
      const seen = d.quote.views.at(-1);
      out.push({ kind: "signature", title: "Signature du client en attente", detail: seen ? "Le client a ouvert le devis et le contrat" : "Le devis et le contrat n'ont pas encore été ouverts", button: "Voir la signature", rank: 4 });
    }
    return out;
  }
  for (const i of d.invoices.filter(late)) out.push({ kind: "facture", title: `${kindName[i.kind]} en retard`, detail: `${formatCents(owed(i))}, attendu le ${longDay(i.dueOn, false)}`, button: "Relancer", rank: 0, invoiceId: i._id });

  if (e.status === "annule") {
    if (e.caution.status === "recue") out.push({ kind: "caution_rendre", title: "Rendre la caution", detail: `${formatCents(e.caution.cents)}, l'événement est annulé`, button: "Rendre", rank: 1 });
    return out;
  }
  if (e.status === "termine") {
    if (atHome) {
      const exit = inventoryOf(d, "sortie");
      if (exit && !exit.signature && exit.rooms.length >= ROOMS.length) out.push({ kind: "etat_sortie", title: "Faire signer l'état des lieux de sortie", detail: `Les ${ROOMS.length} pièces sont vérifiées`, button: "Faire signer", rank: 1 });
      else if (!exit?.signature) out.push({ kind: "etat_sortie", title: "Terminer l'état des lieux de sortie", detail: exit ? `${exit.rooms.length} pièces vérifiées sur ${ROOMS.length}` : `${ROOMS.length} pièces à vérifier`, button: "Terminer", rank: 1 });
      else if (e.caution.status === "recue") out.push({ kind: "caution_rendre", title: "Rendre la caution", detail: `${formatCents(e.caution.cents - suggestedKeep(d))} à rendre sur ${formatCents(e.caution.cents)}`, button: "Rendre", rank: 1 });
    }
    if (!e.review) out.push({ kind: "bilan", title: "Faire le bilan", detail: "Comparer la marge prévue et la marge réelle", button: "Comparer", rank: 5 });
    return out.sort((a, b) => a.rank - b.rank);
  }

  const pending = d.amendments.find((a) => a.status === "envoye");
  if (pending) out.push({ kind: "modification", title: `${who} doit accepter la modification`, detail: `${formatCents(pending.diffCents, { sign: true })}, modification ${pending.number}`, button: "Voir", rank: 3, amendmentId: pending._id });
  if (e.choices.guests !== undefined && e.choices.guests !== e.guests && !pending) out.push({ kind: "invites", title: `${who} annonce ${e.choices.guests} invités au lieu de ${e.guests}`, detail: "Le devis et les commandes sont à ajuster", button: "Préparer la modification", rank: 1 });
  for (const i of d.invoices.filter((x) => x.kind === "acompte" && owed(x) > 0 && !late(x))) out.push({ kind: "facture", title: "Acompte à recevoir", detail: `${formatCents(owed(i))}, à régler avant le ${longDay(i.dueOn, false)}`, button: "Marquer payé", rank: 3, invoiceId: i._id });
  if (atHome) {
    if (e.insurance.status === "deposee") out.push({ kind: "assurance_verifier", title: "Vérifier l'attestation d'assurance", detail: `Déposée par ${who}`, button: "Vérifier", rank: 2 });
    if (e.insurance.status === "attendue" && left <= 45) out.push({ kind: "assurance_demander", title: "Demander l'attestation d'assurance", detail: "Nécessaire avant la remise des clés", button: "Demander", rank: left <= 14 ? 1 : 4 });
    if (e.caution.status === "attendue" && e.caution.cents > 0 && left <= 30) out.push({ kind: "caution_recevoir", title: "Recevoir la caution", detail: `${formatCents(e.caution.cents)}, avant la remise des clés`, button: "Enregistrer", rank: left <= 7 ? 1 : 4 });
  }
  const toSend = d.orders.filter((o) => o.status === "a_envoyer");
  if (toSend.length) out.push({ kind: "commande", title: toSend.length > 1 ? `${toSend.length} commandes à envoyer` : "Une commande à envoyer", detail: toSend.some((o) => o.changed) ? "Un prestataire doit être prévenu d'un changement" : "Préparées à partir du devis signé", button: "Voir", rank: left <= 21 || toSend.some((o) => o.changed) ? 2 : 4, orderId: toSend[0]._id });
  const due = d.tasks.filter((t) => t.doneAt === undefined && t.dueOn <= today && !["acompte", "solde", "invites"].includes(t.key ?? "")).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
  if (due) out.push({ kind: "tache", title: due.label, detail: due.dueOn < today ? `Prévu le ${shortDay(due.dueOn, today)}` : "À faire aujourd'hui", button: "Ouvrir", rank: 2, taskId: due._id });
  return out.sort((a, b) => a.rank - b.rank);
}

/** Les mêmes, pour cette personne : le bilan revient à l'administration. */
export const actionsFor = (user: Pick<Doc<"users">, "role">, d: Dossier, today: Day): NextAction[] => nextActions(d, today).filter((a) => user.role === "admin" || a.kind !== "bilan");

// ------------------------------------------------------------------------------------------------ matériel

export interface Shortage {
  stockItemId: string;
  name: string;
  date: Day;
  needed: number;
  available: number;
  missing: number;
  eventIds: string[];
}

/** Disponible un jour donné : possédé, moins hors service, plus ce qui est loué pour ce jour. */
export const availableOn = (s: Doc<"stockItems">, rentals: readonly Doc<"orders">[], eventIds: ReadonlySet<string>): number =>
  s.owned - s.broken + rentals.filter((o) => o.rental?.stockItemId === s._id && o.status !== "annulee" && o.eventId && eventIds.has(o.eventId)).reduce((a, o) => a + (o.rental?.qty ?? 0), 0);

/** Manques de matériel : les événements du même jour se partagent la réserve. Les options ne comptent pas. */
export function shortages(events: readonly Doc<"events">[], stock: readonly Doc<"stockItems">[], rentals: readonly Doc<"orders">[], items: ReadonlyMap<string, CatalogLike>): Shortage[] {
  const byDay = new Map<Day, Doc<"events">[]>();
  for (const e of events) if (e.kind === "evenement" && e.status === "confirme") byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const out: Shortage[] = [];
  for (const [date, list] of byDay) {
    const need = new Map<string, number>();
    for (const e of list) for (const [id, n] of stockNeeds(e.lines, items)) need.set(id, (need.get(id) ?? 0) + n);
    const ids = new Set(list.map((e) => e._id as string));
    for (const s of stock) {
      if (s.toCount) continue;
      const needed = need.get(s._id) ?? 0;
      const available = availableOn(s, rentals, ids);
      if (needed > available) out.push({ stockItemId: s._id, name: s.name, date, needed, available, missing: needed - available, eventIds: [...ids] });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
