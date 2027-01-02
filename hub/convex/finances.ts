/** Finances : chiffres d'une période, marge par événement, dépenses et export. Les calculs sont dans `shared/finances.ts`. Réservé à l'administration. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { dayInParis, isDay, type Day } from "../shared/dates";
import { csvDay, financesOf, inPeriod, isPeriod, orderCents, signedHt, type Books, type Cell } from "../shared/finances";
import { EXPENSE_CATEGORIES, INVOICE_KIND, INVOICE_STATUS, PAY_METHODS } from "../shared/labels";
import { fileView } from "./files";
import { fail, mutation, query, requireAdmin } from "./lib/functions";
import { catalogMap, clean, money, must, todayParis } from "./model/core";
import { bilanOf } from "./model/dossier";
import { settingsOf } from "./model/settings";

export interface AllBooks extends Books {
  invoices: Doc<"invoices">[];
  orders: Doc<"orders">[];
  expenses: Doc<"expenses">[];
  events: Doc<"events">[];
}
export async function loadBooks(ctx: QueryCtx): Promise<AllBooks> {
  const [invoices, orders, expenses, events, clients, vendors, settings] = await Promise.all([
    ctx.db.query("invoices").collect(), ctx.db.query("orders").collect(), ctx.db.query("expenses").collect(), ctx.db.query("events").collect(), ctx.db.query("clients").collect(), ctx.db.query("vendors").collect(), settingsOf(ctx),
  ]);
  return { invoices, orders, expenses, events: events.filter((e) => e.kind === "evenement"), fixed: settings.fixedCosts, names: new Map([...clients, ...vendors].map((x) => [x._id as string, x.name])) };
}

// ------------------------------------------------------------------------------------------------ marge

export interface MarginRow {
  _id: Id<"events">;
  name: string;
  date: Day;
  status: Doc<"events">["status"];
  salesHtCents: number;
  vendorsCents: number;
  /** Lieu, matériel et dépenses, moins la retenue sur caution. */
  otherCents: number;
  /** Absente pour un événement annulé : rien n'était plus prévu. */
  plannedMarginCents: number | null;
  realMarginCents: number;
  /** Factures de prestataires encore attendues : la marge réelle est alors une estimation. */
  waiting: number;
  /** Un devis non signé ou un événement annulé ne compte pas dans les ventes de la période. */
  counted: boolean;
}

/** Marge de chaque événement de la période, hors taxes. Un événement annulé n'apparaît que s'il a laissé de l'argent, reçu ou dépensé. */
export async function marginRows(ctx: QueryCtx, b: AllBooks, period: string): Promise<MarginRow[]> {
  const items = await catalogMap(ctx);
  const out: MarginRow[] = [];
  for (const e of b.events.filter((x) => inPeriod(x.date, period))) {
    const quote = e.quoteId ? await ctx.db.get(e.quoteId) : null;
    const orders = b.orders.filter((o) => o.eventId === e._id);
    const expenses = b.expenses.filter((x) => x.eventId === e._id);
    const head = { _id: e._id, name: e.name, date: e.date, status: e.status };
    if (e.status === "annule") {
      const sales = b.invoices.filter((i) => i.eventId === e._id && i.status === "payee").reduce((a, i) => a + signedHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp }), 0);
      const vendors = orders.filter((o) => o.status === "facture" || o.status === "payee").reduce((a, o) => a + orderCents(o), 0);
      const other = expenses.reduce((a, x) => a + x.cents, 0) - e.caution.keptCents;
      if (sales || vendors || other) out.push({ ...head, salesHtCents: sales, vendorsCents: vendors, otherCents: other, plannedMarginCents: null, realMarginCents: sales - vendors - other, waiting: 0, counted: true });
      continue;
    }
    const r = bilanOf({ event: e, quote, orders, expenses }, items);
    const vendors = r.rows.filter((x) => x.kind === "prestataire").reduce((a, x) => a + x.realCents, 0);
    out.push({ ...head, salesHtCents: r.salesHtCents, vendorsCents: vendors, otherCents: r.realCents - vendors, plannedMarginCents: r.plannedMarginCents, realMarginCents: r.realMarginCents, waiting: r.waiting, counted: e.status !== "option" });
  }
  return out.sort((a, b2) => a.date.localeCompare(b2.date) || a.name.localeCompare(b2.name, "fr"));
}

const checkPeriod = (p: string): string => {
  if (!isPeriod(p)) throw fail("Cette période n'existe pas.");
  return p;
};

export const overview = query({
  args: { period: v.string() },
  handler: async (ctx, a) => {
    requireAdmin(ctx.user);
    const period = checkPeriod(a.period);
    const b = await loadBooks(ctx);
    const settings = await settingsOf(ctx);
    const events = new Map(b.events.map((e) => [e._id as string, e.name]));
    return {
      ...financesOf(b, period, todayParis()),
      margins: await marginRows(ctx, b, period),
      fixed: settings.fixedCosts,
      vatMode: settings.vatMode,
      expenses: b.expenses.filter((e) => inPeriod(e.on, period)).sort((x, y) => y.on.localeCompare(x.on) || y._creationTime - x._creationTime).map((e) => ({ _id: e._id, label: e.label, category: e.category, cents: e.cents, on: e.on, hasFile: e.fileId !== undefined, eventId: e.eventId ?? null, event: e.eventId ? (events.get(e.eventId) ?? null) : null })),
    };
  },
});

// ------------------------------------------------------------------------------------------------ dépenses

export const expense = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    requireAdmin(ctx.user);
    const key = ctx.db.normalizeId("expenses", id);
    const e = key ? await ctx.db.get(key) : null;
    if (!e) return null;
    const event = e.eventId ? await ctx.db.get(e.eventId) : null;
    return { ...e, event: event ? { _id: event._id, name: event.name } : null, file: await fileView(ctx, e.fileId) };
  },
});

export const saveExpense = mutation({
  args: { id: v.optional(v.id("expenses")), label: v.string(), category: v.string(), cents: v.number(), on: v.string(), fileId: v.optional(v.id("files")) },
  handler: async (ctx, a): Promise<Id<"expenses">> => {
    requireAdmin(ctx.user);
    const label = clean(a.label, 120);
    if (!label) throw fail("Indiquez ce que vous avez payé.");
    if (!(EXPENSE_CATEGORIES as readonly string[]).includes(a.category)) throw fail("Choisissez une catégorie.");
    if (!isDay(a.on)) throw fail("Indiquez la date de la dépense.");
    if (a.on > todayParis()) throw fail("La date de la dépense est dans le futur.");
    if (a.on < "2000-01-01") throw fail("Vérifiez l'année de la dépense.");
    if (a.fileId) await must(ctx, a.fileId, "Ce justificatif");
    const row = { label, category: a.category, cents: money(a.cents, "Le montant", 1), on: a.on, fileId: a.fileId };
    if (!a.id) return ctx.db.insert("expenses", row);
    await must(ctx, a.id, "Cette dépense");
    await ctx.db.patch(a.id, row);
    return a.id;
  },
});

export const removeExpense = mutation({
  args: { id: v.id("expenses") },
  handler: async (ctx, { id }) => {
    requireAdmin(ctx.user);
    await must(ctx, id, "Cette dépense");
    await ctx.db.delete(id);
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ export

const HEAD = ["Journal", "Date", "Numéro", "Nom", "Libellé", "Événement", "Montant HT", "TVA", "Montant TTC", "Taux de TVA", "Échéance", "Réglé le", "Moyen de paiement", "État"];
/** Toutes les pièces de la période. Chaque journal se filtre à part : une facture apparaît à son émission, puis à son règlement. */
export const exportRows = query({
  args: { period: v.string() },
  handler: async (ctx, a): Promise<Cell[][]> => {
    requireAdmin(ctx.user);
    const period = checkPeriod(a.period);
    const b = await loadBooks(ctx);
    const events = new Map(b.events.map((e) => [e._id as string, e.name]));
    const name = (id: string | undefined) => (id ? (b.names.get(id) ?? "") : "");
    const way = (m: keyof typeof PAY_METHODS | undefined) => (m ? PAY_METHODS[m] : undefined);
    const eur = (cents: number) => ({ cents });
    type Row = { on: Day; cells: (Cell | undefined)[] };
    const rows: Row[] = [];
    const add = (journal: string, on: Day, ...cells: Row["cells"]) => rows.push({ on, cells: [journal, csvDay(on), ...cells] });
    for (const i of b.invoices) {
      if (!i.number) continue;
      const ht = signedHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp });
      const rate = i.vatMode === "franchise" ? "Franchise" : `${String(i.vatRateBp / 100).replace(".", ",")} %`;
      const cells: Row["cells"] = [i.number, i.clientSnapshot?.name ?? name(i.clientId), i.label || INVOICE_KIND[i.kind], events.get(i.eventId), eur(ht), eur(i.amountCents - ht), eur(i.amountCents), rate, csvDay(i.dueOn), csvDay(i.paidOn), way(i.paidBy), INVOICE_STATUS[i.status].label];
      if (inPeriod(i.issueOn, period)) add("Ventes", i.issueOn, ...cells);
      if (i.status === "payee" && inPeriod(i.paidOn, period)) add("Encaissements", i.paidOn!, ...cells);
    }
    for (const e of b.events) if (e.caution.status === "rendue" && e.caution.keptCents > 0 && inPeriod(e.caution.returnedOn, period)) add("Encaissements", e.caution.returnedOn!, undefined, name(e.clientId), "Retenue sur caution", e.name, eur(e.caution.keptCents), eur(0), eur(e.caution.keptCents), "Hors TVA", undefined, csvDay(e.caution.returnedOn), way(e.caution.method), "Retenue");
    for (const o of b.orders) {
      if (!o.invoice && o.status !== "payee") continue;
      const got = o.invoice ? dayInParis(o.invoice.at) : undefined;
      const cells: Row["cells"] = [o.invoice?.ref ?? o.number, name(o.vendorId), o.title, o.eventId ? events.get(o.eventId) : undefined, eur(orderCents(o)), undefined, undefined, undefined, csvDay(o.invoice?.dueOn), csvDay(o.paidOn), way(o.paidBy), o.status === "payee" ? "Payée" : "À payer"];
      if (got && o.status !== "annulee" && inPeriod(got, period)) add("Achats", got, ...cells);
      if (o.status === "payee" && inPeriod(o.paidOn, period)) add("Paiements", o.paidOn!, ...cells);
    }
    for (const e of b.expenses) if (inPeriod(e.on, period)) add("Dépenses", e.on, undefined, name(e.vendorId), `${e.label}, ${e.category}`, e.eventId ? events.get(e.eventId) : undefined, eur(e.cents), undefined, undefined, undefined, undefined, csvDay(e.on), undefined, "Payée");
    const order = ["Ventes", "Encaissements", "Achats", "Paiements", "Dépenses"];
    rows.sort((x, y) => order.indexOf(x.cells[0] as string) - order.indexOf(y.cells[0] as string) || x.on.localeCompare(y.on) || String(x.cells[2] ?? "").localeCompare(String(y.cells[2] ?? "")));
    return [HEAD, ...rows.map((r) => r.cells.map((c) => c ?? null))];
  },
});
