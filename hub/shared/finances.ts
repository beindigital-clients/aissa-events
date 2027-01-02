/**
 * Calculs des finances, sans base de données. Une seule règle par chiffre :
 * - Encaissé, dépensé : ce qui a bougé pendant la période, à la date du paiement.
 * - À encaisser, en retard, à payer : ce qui reste dû aujourd'hui, toutes périodes confondues.
 * - Les entrées sont TTC chez le client ; elles se comparent aux sorties hors taxes.
 * - La TVA est celle contenue dans les sommes encaissées. Un avoir remboursé la diminue, une retenue sur caution n'en porte pas.
 */
import { addMonths, isDay, monthName, monthOf, type Day } from "./dates";
import { INVOICE_KIND } from "./labels";
import { toHt, type Vat } from "./money";

/** « 2027 » ou « 2027-01 ». */
export type Period = string;
export const isPeriod = (s: string | null | undefined): s is Period => !!s && /^(19|20)\d{2}(-(0[1-9]|1[0-2]))?$/.test(s);
export const isMonth = (p: Period): boolean => p.length === 7;
export const inPeriod = (day: Day | undefined, p: Period): boolean => !!day && day.startsWith(`${p}-`);
export const periodName = (p: Period): string => (isMonth(p) ? monthName(p) : `l'année ${p}`);
export const shiftPeriod = (p: Period, n: number): Period => (isMonth(p) ? addMonths(p, n) : String(Number(p) + n));
/** Mois montrés par le graphique : l'année entière, ou trois mois avant et deux mois après le mois choisi. */
export const chartMonths = (p: Period): string[] => (isMonth(p) ? [-3, -2, -1, 0, 1, 2].map((n) => addMonths(p, n)) : Array.from({ length: 12 }, (_, i) => `${p}-${String(i + 1).padStart(2, "0")}`));

interface InvoiceLike { _id: string; number?: string; kind: string; status: string; eventId: string; clientId: string; amountCents: number; vatMode: Vat["mode"]; vatRateBp: number; dueOn: Day; paidOn?: Day; refInvoiceId?: string }
interface OrderLike { _id: string; number: string; vendorId: string; eventId?: string; status: string; title: string; totalCents: number; neededOn?: Day; invoice?: { cents: number; dueOn?: Day; at: number }; paidOn?: Day }
interface ExpenseLike { _id: string; label: string; category: string; cents: number; on: Day; eventId?: string }
interface EventLike { _id: string; name: string; caution: { status: string; keptCents: number; returnedOn?: Day } }
export interface Books {
  invoices: readonly InvoiceLike[];
  orders: readonly OrderLike[];
  expenses: readonly ExpenseLike[];
  events: readonly EventLike[];
  fixed: readonly { label: string; monthlyCents: number }[];
  /** Nom de chaque client et prestataire. */
  names: ReadonlyMap<string, string>;
}
/** Une ligne qui explique un chiffre. `cents` est le montant compté dans ce chiffre. */
export interface Entry { id: string; label: string; detail: string; on?: Day; cents: number; htCents: number; vatCents: number; href: string }

/** Ce qu'il reste à régler sur une facture émise : ses avoirs en attente s'en déduisent. Rien sur un avoir. */
export const owedOf = (i: Pick<InvoiceLike, "_id" | "kind" | "status" | "amountCents">, all: readonly Pick<InvoiceLike, "kind" | "status" | "amountCents" | "refInvoiceId">[]): number =>
  i.status !== "emise" || i.kind === "avoir" ? 0 : Math.max(0, all.reduce((a, x) => a + (x.kind === "avoir" && x.status === "emise" && x.refInvoiceId === i._id ? x.amountCents : 0), i.amountCents));

/** Hors taxes, avec le même arrondi pour une facture et pour l'avoir qui l'annule. */
export const signedHt = (ttc: number, vat: Vat): number => (ttc < 0 ? -toHt(-ttc, vat) : toHt(ttc, vat));
export const orderCents = (o: Pick<OrderLike, "totalCents" | "invoice">): number => o.invoice?.cents ?? o.totalCents;
export const total = (rows: readonly Entry[], key: "cents" | "htCents" | "vatCents" = "cents"): number => rows.reduce((a, r) => a + r[key], 0);
const byDay = (a: Entry, b: Entry): number => (b.on ?? "").localeCompare(a.on ?? "") || a.label.localeCompare(b.label, "fr");
const later = (a: Day, b: Day): Day => (a > b ? a : b);

function invoiceEntry(b: Books, i: InvoiceLike, on: Day): Entry {
  const htCents = signedHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp });
  return { id: i._id, label: `${INVOICE_KIND[i.kind] ?? "Facture"}, ${b.names.get(i.clientId) ?? "client supprimé"}`, detail: i.number ?? "Pas encore émise", on, cents: i.amountCents, htCents, vatCents: i.amountCents - htCents, href: `/devis?vue=factures&fiche=${i._id}` };
}
const plainEntry = (id: string, label: string, detail: string, on: Day | undefined, cents: number, href: string): Entry => ({ id, label, detail, on, cents, htCents: cents, vatCents: 0, href });
const orderEntry = (b: Books, o: OrderLike, on: Day | undefined): Entry => plainEntry(o._id, b.names.get(o.vendorId) ?? "Prestataire supprimé", `${o.number}, ${o.title}`, on, orderCents(o), `/achats?fiche=${o._id}`);

/** Argent reçu : factures réglées, avoirs remboursés (en moins), retenues sur caution. */
export const received = (b: Books): Entry[] => [
  ...b.invoices.filter((i) => i.status === "payee" && i.paidOn).map((i) => invoiceEntry(b, i, i.paidOn!)),
  ...b.events.filter((e) => e.caution.status === "rendue" && e.caution.keptCents > 0 && e.caution.returnedOn).map((e) => plainEntry(`retenue:${e._id}`, "Retenue sur caution", e.name, e.caution.returnedOn, e.caution.keptCents, `/evenements/${e._id}`)),
];
/** Argent sorti, hors charges fixes : commandes payées et dépenses. */
export function paidOut(b: Books): Entry[] {
  const events = new Map(b.events.map((e) => [e._id, e.name]));
  return [
    ...b.orders.filter((o) => o.status === "payee" && o.paidOn).map((o) => orderEntry(b, o, o.paidOn)),
    ...b.expenses.map((e) => plainEntry(e._id, e.label, e.eventId ? `${e.category}, ${events.get(e.eventId) ?? "événement supprimé"}` : e.category, e.on, e.cents, `/finances?periode=${monthOf(e.on)}&depense=${e._id}`)),
  ];
}

/** Premier mois compté pour les charges fixes : celui du premier mouvement connu, au plus tard le mois en cours. */
export function firstMonth(b: Books, today: Day): string {
  const days = [...b.invoices.map((i) => i.paidOn), ...b.orders.map((o) => o.paidOn), ...b.expenses.map((e) => e.on)].filter(isDay);
  return days.reduce((a, d) => (monthOf(d) < a ? monthOf(d) : a), monthOf(today));
}
const fixedEntries = (b: Books, months: readonly string[]): Entry[] =>
  months.length ? b.fixed.filter((f) => f.monthlyCents > 0).map((f, n) => plainEntry(`fixe:${n}`, f.label, months.length > 1 ? `Charge fixe, ${months.length} mois` : "Charge fixe du mois", undefined, f.monthlyCents * months.length, "/reglages?section=charges")) : [];
const monthsOf = (p: Period): string[] => (isMonth(p) ? [p] : chartMonths(p));

export interface Bar { month: string; inCents: number; inPlannedCents: number; outCents: number; outPlannedCents: number }
export interface Finances {
  received: Entry[];
  spent: Entry[];
  toReceive: Entry[];
  late: Entry[];
  toPay: Entry[];
  receivedCents: number;
  receivedHtCents: number;
  vatCents: number;
  spentCents: number;
  toReceiveCents: number;
  /** Part de « à encaisser » dont la facture n'est pas encore émise. */
  plannedCents: number;
  lateCents: number;
  toPayCents: number;
  /** Part de « à payer » dont la facture est arrivée. */
  billedCents: number;
  /** Montants hors taxes. Les mois à venir ne contiennent que des prévisions. */
  bars: Bar[];
}

export function financesOf(b: Books, period: Period, today: Day): Finances {
  const now = monthOf(today);
  const start = firstMonth(b, today);
  const done = (m: string) => m >= start && m <= now;
  const allIn = received(b);
  const allOut = paidOut(b);
  const open = b.invoices.filter((i) => i.status === "emise" || i.status === "prevue");
  const owed = b.orders.filter((o) => o.status !== "payee" && o.status !== "annulee");
  const due = (o: OrderLike): Day | undefined => o.invoice?.dueOn ?? o.neededOn;

  const inRows = allIn.filter((r) => inPeriod(r.on, period)).sort(byDay);
  const spent = [...allOut.filter((r) => inPeriod(r.on, period)).sort(byDay), ...fixedEntries(b, monthsOf(period).filter(done))];
  const oldest = (a: Entry, c: Entry) => (a.on ?? "9").localeCompare(c.on ?? "9");
  const toReceive = open.map((i) => invoiceEntry(b, i, i.dueOn)).sort(oldest);
  const late = open.filter((i) => i.dueOn < today && owedOf(i, open) > 0).map((i) => invoiceEntry(b, { ...i, amountCents: owedOf(i, open) }, i.dueOn)).sort(oldest);
  const toPay = owed.map((o) => orderEntry(b, o, due(o))).sort(oldest);

  // ce qui est attendu et déjà dépassé compte dans le mois en cours
  const nextIn = open.map((i) => invoiceEntry(b, i, later(i.dueOn, today)));
  const nextOut = owed.map((o) => orderEntry(b, o, later(due(o) ?? today, today)));
  const monthly = b.fixed.reduce((a, f) => a + f.monthlyCents, 0);
  const sum = (rows: Entry[], m: string) => total(rows.filter((r) => inPeriod(r.on, m)), "htCents");
  return {
    received: inRows, spent, toReceive, late, toPay,
    receivedCents: total(inRows), receivedHtCents: total(inRows, "htCents"), vatCents: total(inRows, "vatCents"), spentCents: total(spent),
    toReceiveCents: total(toReceive), plannedCents: open.filter((i) => i.status === "prevue").reduce((a, i) => a + i.amountCents, 0), lateCents: total(late),
    toPayCents: total(toPay), billedCents: owed.filter((o) => o.status === "facture").reduce((a, o) => a + orderCents(o), 0),
    bars: chartMonths(period).map((month) => ({ month, inCents: sum(allIn, month), inPlannedCents: sum(nextIn, month), outCents: sum(allOut, month) + (done(month) ? monthly : 0), outPlannedCents: sum(nextOut, month) + (month > now ? monthly : 0) })),
  };
}

// ------------------------------------------------------------------------------------------------ export

export type Cell = string | { cents: number } | null;
/** Un texte qui commence comme une formule est neutralisé : un tableur l'exécuterait sinon à l'ouverture. */
const cell = (c: Cell): string => {
  if (c === null) return "";
  if (typeof c !== "string") return `${c.cents < 0 ? "-" : ""}${Math.floor(Math.abs(c.cents) / 100)},${String(Math.abs(c.cents) % 100).padStart(2, "0")}`;
  const safe = /^\s*[=+\-@\t\r]/.test(c) ? `'${c}` : c;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** Fichier lu par Excel en français : point-virgule, virgule décimale, UTF-8 avec BOM. */
export const toCsv = (rows: readonly Cell[][]): string => `\ufeff${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
/** « 02/01/2027 ». */
export const csvDay = (day: Day | undefined): string | undefined => (day ? day.split("-").reverse().join("/") : undefined);
export const periodLabel = (p: Period): string => (isMonth(p) ? `en ${monthName(p)}` : `en ${p}`);
