/**
 * Ce que chaque document PDF contient. Les données arrivent toutes prêtes : un document se fabrique aussi bien depuis le hub que depuis
 * l'espace client, sans personne connectée. `devisData`, `factureData`… les préparent à partir des fiches Convex.
 */
import type { Doc } from "@convex/_generated/dataModel";
import { dayInParis, type Day } from "@shared/dates";
import type { Vat } from "@shared/money";

export type DocCompany = Doc<"quotes">["company"];
/** La signature telle qu'elle s'imprime. */
export type DocSignature = Pick<NonNullable<Doc<"quotes">["signature"]>, "name" | "at" | "way" | "hash">;
export interface DocClient {
  name: string;
  contactName?: string;
  address?: string;
  email?: string;
  phone?: string;
  siret?: string;
  /** Une entreprise voit les pénalités de retard et l'indemnité de 40 €. */
  kind?: "particulier" | "entreprise";
}
export interface DocEvent {
  name: string;
  type?: string;
  date: Day;
  startTime?: string;
  endTime?: string;
  guests?: number;
  venue?: "espace" | "exterieur";
  venueAddress?: string;
}
export interface DocLine {
  name: string;
  description?: string;
  unit?: string;
  qty: number;
  priceCents: number;
  /** Ce que comprend une formule, fixé à l'envoi du devis. */
  includes?: { name: string; qty: number }[];
}

export interface DevisData {
  number: string;
  status: Doc<"quotes">["status"];
  createdOn: Day;
  validUntil: Day;
  company: DocCompany;
  client: DocClient;
  event: DocEvent;
  lines: DocLine[];
  discountCents: number;
  totalCents: number;
  vat: Vat;
  depositPct: number;
  balanceDays: number;
  cautionCents: number;
  message?: string;
  clauses: { title: string; body: string }[];
  signature?: DocSignature;
}
export interface FactureData {
  /** Absent : facture seulement prévue, le PDF porte la mention « Projet ». */
  number?: string;
  kind: Doc<"invoices">["kind"];
  status: Doc<"invoices">["status"];
  issueOn: Day;
  dueOn: Day;
  company: DocCompany;
  client: DocClient;
  label: string;
  /** Négatif pour un avoir. */
  amountCents: number;
  vat: Vat;
  quoteNumber?: string;
  event: Pick<DocEvent, "name" | "date">;
  /** Facture corrigée par cet avoir. */
  refNumber?: string;
  refDate?: Day;
  /** Sur un solde : les prestations réalisées et ce qui a déjà été facturé. */
  detail?: { lines: DocLine[]; discountCents: number; totalCents: number; already: { number: string; label: string; cents: number }[] };
  paidOn?: Day;
  paidBy?: Doc<"invoices">["paidBy"];
}
export interface AvenantData {
  number: string;
  quoteNumber: string;
  quoteSignedOn?: Day;
  createdOn: Day;
  company: DocCompany;
  client: DocClient;
  event: DocEvent;
  /** Lignes de `diffLines` et de `amendmentChanges`. */
  rows: { name: string; kind: "ajoute" | "modifie" | "retire"; detail: string; diffCents: number; includes?: DocLine["includes"] }[];
  other: { label: string; before: string; after: string }[];
  beforeCents: number;
  afterCents: number;
  diffCents: number;
  vat: Vat;
  note?: string;
  signature?: DocSignature;
}
export interface CommandeData {
  number: string;
  createdOn: Day;
  company: DocCompany;
  vendor: { name: string; contactName?: string; address?: string; city?: string; email?: string; phone?: string; siret?: string };
  title: string;
  /** Prix hors taxes. */
  lines: { name: string; qty: number; unitCents: number }[];
  totalCents: number;
  neededOn?: Day;
  note?: string;
  event?: DocEvent;
}

export interface DocumentData {
  devis: DevisData;
  facture: FactureData;
  avenant: AvenantData;
  commande: CommandeData;
}
export type DocumentKind = keyof DocumentData;

// ------------------------------------------------------------------------------------------------ depuis les fiches

type ClientLike = { name: string; contactName?: string; address?: string; email?: string; phone?: string; siret?: string; kind?: "particulier" | "entreprise" } | null | undefined;
const client = (c: ClientLike): DocClient => ({ name: c?.name ?? "Client", contactName: c?.contactName, address: c?.address, email: c?.email, phone: c?.phone, siret: c?.siret, kind: c?.kind });
const event = (e: DocEvent): DocEvent => ({ name: e.name, type: e.type, date: e.date, startTime: e.startTime, endTime: e.endTime, guests: e.guests, venue: e.venue, venueAddress: e.venueAddress });

type QuoteLike = Pick<Doc<"quotes">, "number" | "status" | "createdAt" | "validUntil" | "company" | "eventName" | "eventType" | "eventDate" | "guests" | "venue" | "lines" | "discountCents" | "totalCents" | "vatMode" | "vatRateBp" | "depositPct" | "balanceDays" | "cautionCents" | "clauses"> &
  Partial<Pick<Doc<"quotes">, "sentAt" | "startTime" | "endTime" | "venueAddress" | "message">> & { signature?: DocSignature };
export const devisData = (q: QuoteLike, c: ClientLike): DevisData => ({
  number: q.number, status: q.status, createdOn: dayInParis(q.sentAt ?? q.createdAt), validUntil: q.validUntil, company: q.company, client: client(c),
  event: event({ name: q.eventName, type: q.eventType, date: q.eventDate, startTime: q.startTime, endTime: q.endTime, guests: q.guests, venue: q.venue, venueAddress: q.venueAddress }),
  lines: q.lines.map(({ frozen, ...l }) => ({ ...l, includes: frozen?.includes })), discountCents: q.discountCents, totalCents: q.totalCents, vat: { mode: q.vatMode, rateBp: q.vatRateBp }, depositPct: q.depositPct, balanceDays: q.balanceDays, cautionCents: q.cautionCents,
  message: q.message, clauses: q.clauses, signature: q.signature,
});

type InvoiceLike = Pick<Doc<"invoices">, "kind" | "status" | "issueOn" | "dueOn" | "label" | "amountCents" | "vatMode" | "vatRateBp"> & Partial<Pick<Doc<"invoices">, "number" | "company" | "clientSnapshot" | "detail" | "paidOn" | "paidBy">>;
/** `fallback` sert à une facture pas encore émise : son émetteur et son client ne sont pas encore figés. */
export const factureData = (i: InvoiceLike, fallback: { company: DocCompany; client?: ClientLike; quoteNumber?: string; event: Pick<DocEvent, "name" | "date">; ref?: { number?: string; issueOn: Day } | null }): FactureData => ({
  number: i.number, kind: i.kind, status: i.status, issueOn: i.issueOn, dueOn: i.dueOn, company: i.company ?? fallback.company, client: client(i.clientSnapshot ?? fallback.client), label: i.label, amountCents: i.amountCents,
  vat: { mode: i.vatMode, rateBp: i.vatRateBp }, quoteNumber: i.detail?.quoteNumber ?? fallback.quoteNumber, event: i.detail ? { name: i.detail.eventName, date: i.detail.eventDate } : fallback.event, refNumber: fallback.ref?.number, refDate: fallback.ref?.issueOn,
  detail: i.detail?.lines ? { lines: i.detail.lines, discountCents: i.detail.discountCents ?? 0, totalCents: i.detail.totalCents ?? 0, already: i.detail.already ?? [] } : undefined, paidOn: i.paidOn, paidBy: i.paidBy,
});

/** `changes` vient de `amendmentChanges` (convex/model/engine.ts), que les requêtes de modification rendent déjà. */
export const avenantData = (a: Pick<Doc<"amendments">, "number" | "createdAt" | "before" | "after" | "diffCents"> & { note?: string; sentAt?: number; signature?: DocSignature }, q: QuoteLike, c: ClientLike, changes: Pick<AvenantData, "rows" | "other">): AvenantData => ({
  number: a.number, quoteNumber: q.number, quoteSignedOn: q.signature ? dayInParis(q.signature.at) : undefined, createdOn: dayInParis(a.sentAt ?? a.createdAt), company: q.company, client: client(c),
  event: event({ name: q.eventName, type: q.eventType, date: a.after.date, startTime: a.after.startTime ?? q.startTime, endTime: a.after.endTime ?? q.endTime, guests: a.after.guests, venue: q.venue, venueAddress: q.venueAddress }),
  rows: changes.rows, other: changes.other, beforeCents: a.before.totalCents, afterCents: a.after.totalCents, diffCents: a.diffCents, vat: { mode: q.vatMode, rateBp: q.vatRateBp }, note: a.note, signature: a.signature,
});

export const commandeData = (o: Pick<Doc<"orders">, "number" | "title" | "lines" | "totalCents" | "_creationTime"> & { neededOn?: Day; note?: string; sentAt?: number }, vendor: CommandeData["vendor"], company: DocCompany, e?: DocEvent | null): CommandeData => ({
  number: o.number, createdOn: dayInParis(o.sentAt ?? o._creationTime), company, vendor: { name: vendor.name, contactName: vendor.contactName, address: vendor.address, city: vendor.city, email: vendor.email, phone: vendor.phone, siret: vendor.siret },
  title: o.title, lines: o.lines, totalCents: o.totalCents, neededOn: o.neededOn, note: o.note, event: e ? event(e) : undefined,
});
