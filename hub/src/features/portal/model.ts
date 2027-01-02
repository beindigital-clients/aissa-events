/** Ce que l'espace client demande ou montre selon l'étape. Calculs purs, testés dans `tests/espace-etapes.test.ts`. */
import type { PortalView, SignedView } from "@convex/portal";
import { capital, dayInParis as dayOf, daysBetween, frenchTime, longDay, type Day } from "@shared/dates";
import { formatQty } from "@shared/money";
import type { AvenantData, DevisData, DocCompany, FactureData } from "@/features/documents/types";

export type Invoice = SignedView["invoices"][number];
export type Amendment = NonNullable<SignedView["amendment"]>;
export type Inventory = SignedView["inventories"][number];
export type Line = PortalView["quote"]["lines"][number];

export const isSigned = (v: PortalView): v is SignedView => "invoices" in v;
/** L'événement a eu lieu : plus rien à préparer, seulement à conclure. */
export const isOver = (v: SignedView, today: Day): boolean => v.event.status === "termine" || v.event.date < today;

export type Step = "modification" | "payer" | "entree" | "sortie" | "assurance" | "invites" | "style";

/** Ce qui attend le client, du plus pressé au moins pressé. Le premier s'affiche en haut de la page. */
export function steps(v: SignedView, today: Day): Step[] {
  const { event: e } = v;
  if (e.status === "annule") return [];
  const out: Step[] = [];
  if (v.amendment && !isOver(v, today)) out.push("modification");
  if (toPay(v)) out.push("payer");
  for (const phase of ["entree", "sortie"] as const) if (v.inventories.some((i) => i.phase === phase && !i.signature)) out.push(phase);
  if (isOver(v, today)) return out;
  const insurance = e.insurance?.status;
  if (insurance === "demandee") out.push("assurance");
  if (!v.amendment && !guestsAnswered(v)) out.push("invites");
  if (e.hasDecor && !e.choices.style) out.push("style");
  if (insurance === "attendue") out.push("assurance");
  return out;
}
export const guestsAnswered = ({ event: e }: SignedView): boolean => e.choices.guestsConfirmed || e.choices.guests !== undefined;
/** Le client annonce un autre nombre que celui du devis : Aïssa prépare une modification. */
export const announced = ({ event: e }: SignedView): number | undefined => (e.choices.guests !== undefined && e.choices.guests !== e.guests ? e.choices.guests : undefined);

/** La facture à régler en premier. */
export const toPay = (v: SignedView): Invoice | undefined => v.invoices.filter((i) => i.owedCents > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];

export type Progress = { label: string; done: boolean };
export function progress(v: PortalView, today: Day): Progress[] {
  if (!isSigned(v)) return [{ label: "Signature", done: false }, { label: "Acompte", done: false }, { label: "Préparation", done: false }, { label: "Jour J", done: false }];
  const over = isOver(v, today);
  const deposit = v.invoices.filter((i) => i.kind === "acompte" && i.status !== "annulee");
  return [
    { label: "Signature", done: true },
    { label: "Acompte", done: deposit.every((i) => i.status === "payee") },
    { label: "Préparation", done: over || steps(v, today).length === 0 && v.invoices.every((i) => i.status !== "prevue" && i.owedCents === 0) },
    { label: "Jour J", done: over },
  ];
}

// ------------------------------------------------------------------------------------------------ phrases

/** « 14 h », « 14 h 30 ». */
export const hour = (t: string): string => frenchTime(t).replace(/ 00$/, "").replace(/ /g, "\u00a0");
/** L'état d'une facture, dit au client. */
export function payLabel(i: Invoice, today: Day): { label: string; tone: "success" | "warning" | "danger" | "neutral" } | null {
  if (i.status === "payee") return { label: i.kind === "avoir" ? "Réglé" : "Payé", tone: "success" };
  if (i.status !== "emise" || i.kind === "avoir") return null;
  return i.dueOn < today ? { label: "En retard", tone: "danger" } : { label: "À régler", tone: "warning" };
}
export const whenText = (e: { date: Day; startTime?: string; endTime?: string }): string => `${capital(longDay(e.date))}${e.startTime ? `, ${hour(e.startTime)}${e.endTime ? ` à ${hour(e.endTime)}` : ""}` : ""}`;
export const whereText = (e: { venue: "espace" | "exterieur"; venueAddress?: string }, address: string): string => (e.venue === "espace" ? `Espace Events, ${address}` : (e.venueAddress ?? "Lieu à préciser"));
export const countdown = (date: Day, today: Day): string => {
  const n = daysBetween(today, date);
  return n === 0 ? "C'est aujourd'hui" : n === 1 ? "C'est demain" : n > 1 ? `Dans ${n} jours` : "";
};
/** « 50 chaises Napoléon » s'écrit « 50 × chaise Napoléon » : aucun pluriel à deviner. */
const lower = (s: string): string => (/^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const includesText = (l: Line): string => l.includes.map((c) => (c.qty > 1 ? `${formatQty(c.qty)} × ${lower(c.name)}` : lower(c.name))).join(", ");
/** L'IBAN par groupes de quatre, comme sur un relevé. */
export const ibanText = (iban: string): string => iban.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");

// ------------------------------------------------------------------------------------------------ documents

export function quoteDoc(v: PortalView): DevisData {
  const q = v.quote;
  return {
    number: q.number, status: q.status, createdOn: dayOf(q.sentAt ?? q.createdAt), validUntil: q.validUntil, company: q.company, client: v.client,
    event: { name: q.eventName, type: q.eventType, date: q.eventDate, startTime: q.startTime, endTime: q.endTime, guests: q.guests, venue: q.venue, venueAddress: q.venueAddress },
    lines: q.lines, discountCents: q.discountCents, totalCents: q.totalCents, vat: { mode: q.vatMode, rateBp: q.vatRateBp }, depositPct: q.depositPct, balanceDays: q.balanceDays, cautionCents: q.cautionCents, message: q.message, clauses: q.clauses, signature: q.signature,
  };
}
export const invoiceDoc = (v: SignedView, i: Invoice): FactureData => ({
  number: i.number, kind: i.kind, status: i.status, issueOn: i.issueOn, dueOn: i.dueOn, company: i.company as DocCompany, client: i.client ?? v.client, label: i.label, amountCents: i.amountCents,
  vat: { mode: i.vatMode, rateBp: i.vatRateBp }, quoteNumber: i.quoteNumber, event: i.event, refNumber: i.refNumber, refDate: i.refDate, detail: i.detail, paidOn: i.paidOn, paidBy: i.paidBy,
});
export const amendmentDoc = (v: SignedView, a: SignedView["accepted"][number]): AvenantData => ({
  number: a.number, quoteNumber: v.quote.number, quoteSignedOn: v.quote.signature ? dayOf(v.quote.signature.at) : undefined, createdOn: dayOf(a.at), company: v.quote.company, client: v.client,
  event: { name: v.event.name, type: v.event.type, date: a.date, startTime: a.startTime ?? v.event.startTime, endTime: a.endTime ?? v.event.endTime, guests: a.guests, venue: v.event.venue, venueAddress: v.event.venueAddress },
  rows: a.rows, other: a.other, beforeCents: a.beforeCents, afterCents: a.afterCents, diffCents: a.diffCents, vat: { mode: v.quote.vatMode, rateBp: v.quote.vatRateBp }, note: a.note, signature: a.signature,
});
