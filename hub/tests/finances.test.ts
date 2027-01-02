import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { cancelEvent, payInvoice } from "../convex/model/engine";
import { addDays, addMonths, dayInParis } from "../shared/dates";
import { chartMonths, csvDay, financesOf, isPeriod, shiftPeriod, signedHt, toCsv, type Books } from "../shared/finances";
import { hub } from "./support";

const TODAY = "2027-03-15";
const invoice = (x: Partial<Books["invoices"][number]>): Books["invoices"][number] => ({ _id: Math.random().toString(36), number: "F-1", kind: "acompte", status: "payee", eventId: "e", clientId: "c", amountCents: 12_000, vatMode: "assujetti", vatRateBp: 2000, dueOn: "2027-03-01", paidOn: "2027-03-02", ...x });
const order = (x: Partial<Books["orders"][number]>): Books["orders"][number] => ({ _id: Math.random().toString(36), number: "C-1", vendorId: "v", eventId: "e", status: "payee", title: "DJ", totalCents: 5_000, paidOn: "2027-03-03", ...x });
const books = (x: Partial<Books> = {}): Books => ({ invoices: [], orders: [], expenses: [], events: [], fixed: [], names: new Map([["c", "Léa"], ["v", "DJ"]]), ...x });

describe("périodes", () => {
  it("accepte un mois ou une année, rien d'autre", () => {
    for (const ok of ["2027", "2027-01", "2027-12"]) expect(isPeriod(ok)).toBe(true);
    for (const no of ["", null, "2027-13", "2027-00", "27", "2027-1", "2027-01-01", "abcd"]) expect(isPeriod(no)).toBe(false);
  });
  it("passe d'une année à l'autre", () => {
    expect(shiftPeriod("2027-01", -1)).toBe("2026-12");
    expect(shiftPeriod("2027", 1)).toBe("2028");
    expect(chartMonths("2027-01")).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(chartMonths("2027")).toHaveLength(12);
  });
});

describe("encaissé, à encaisser, en retard", () => {
  it("compte à la date du paiement, pas de la facture", () => {
    const b = books({ invoices: [invoice({ paidOn: "2027-02-28" }), invoice({ paidOn: "2027-03-01" })] });
    expect(financesOf(b, "2027-03", TODAY).receivedCents).toBe(12_000);
    expect(financesOf(b, "2027-02", TODAY).receivedCents).toBe(12_000);
    expect(financesOf(b, "2027", TODAY).receivedCents).toBe(24_000);
  });
  it("un avoir remboursé diminue l'encaissé et la TVA", () => {
    const f = financesOf(books({ invoices: [invoice({}), invoice({ kind: "avoir", amountCents: -6_000 })] }), "2027-03", TODAY);
    expect([f.receivedCents, f.receivedHtCents, f.vatCents]).toEqual([6_000, 5_000, 1_000]);
  });
  it("une facture annulée et son avoir ne comptent nulle part", () => {
    const f = financesOf(books({ invoices: [invoice({ status: "annulee", paidOn: undefined }), invoice({ status: "annulee", kind: "avoir", amountCents: -12_000, paidOn: undefined })] }), "2027-03", TODAY);
    expect([f.receivedCents, f.toReceiveCents, f.lateCents]).toEqual([0, 0, 0]);
  });
  it("le retard commence le lendemain de l'échéance, et seulement pour une facture émise", () => {
    const due = (dueOn: string, status = "emise", kind = "solde") => invoice({ dueOn, status, kind, paidOn: undefined });
    const f = financesOf(books({ invoices: [due(TODAY), due("2027-03-14"), due("2027-03-10", "prevue"), { ...due("2027-03-01", "emise", "avoir"), amountCents: -2_000 }] }), "2027-03", TODAY);
    expect(f.lateCents).toBe(12_000);
    expect(f.toReceiveCents).toBe(34_000);
    expect(f.plannedCents).toBe(12_000);
  });
  it("une retenue sur caution est encaissée sans TVA, une fois la caution rendue", () => {
    const e = (status: string) => ({ _id: "e", name: "Fête", caution: { status, keptCents: 4_500, returnedOn: "2027-03-09" } });
    expect(financesOf(books({ events: [e("rendue")] }), "2027-03", TODAY)).toMatchObject({ receivedCents: 4_500, receivedHtCents: 4_500, vatCents: 0 });
    expect(financesOf(books({ events: [e("recue")] }), "2027-03", TODAY).receivedCents).toBe(0);
  });
});

describe("TVA et arrondis", () => {
  it("facture et avoir du même montant s'annulent au centime près", () => {
    for (const rateBp of [550, 1000, 2000]) for (let c = 1; c < 400; c += 7) {
      const vat = { mode: "assujetti", rateBp } as const;
      expect(signedHt(c, vat) + signedHt(-c, vat)).toBe(0);
    }
  });
  it("HT et TVA redonnent toujours le TTC", () => {
    const f = financesOf(books({ invoices: [33_333, 1, 99, 10_001].map((amountCents) => invoice({ amountCents })) }), "2027-03", TODAY);
    expect(f.receivedHtCents + f.vatCents).toBe(f.receivedCents);
  });
  it("en franchise, aucune TVA et HT égal au TTC", () => expect(financesOf(books({ invoices: [invoice({ vatMode: "franchise" })] }), "2027-03", TODAY)).toMatchObject({ receivedHtCents: 12_000, vatCents: 0 }));
  it("un changement de régime ne touche pas les anciennes factures", () => expect(financesOf(books({ invoices: [invoice({ vatMode: "franchise" }), invoice({})] }), "2027-03", TODAY).vatCents).toBe(2_000));
});

describe("dépensé et à payer", () => {
  it("prend la facture du prestataire plutôt que le montant commandé", () => {
    const b = books({ orders: [order({ invoice: { cents: 5_600, at: 0 } }), order({ status: "facture", paidOn: undefined, invoice: { cents: 7_000, at: 0, dueOn: "2027-04-02" } }), order({ status: "envoyee", paidOn: undefined }), order({ status: "annulee", paidOn: undefined })] });
    expect(financesOf(b, "2027-03", TODAY)).toMatchObject({ spentCents: 5_600, toPayCents: 12_000, billedCents: 7_000 });
  });
  it("compte les charges fixes du premier mouvement au mois en cours, jamais avant ni après", () => {
    const b = books({ fixed: [{ label: "Loyer", monthlyCents: 1_000 }], expenses: [{ _id: "d", label: "Nappes", category: "Fournitures", cents: 300, on: "2027-02-10" }] });
    expect(["2027-01", "2027-02", "2027-03", "2027-04"].map((p) => financesOf(b, p, TODAY).spentCents)).toEqual([0, 1_300, 1_000, 0]);
    expect(financesOf(b, "2027", TODAY).spentCents).toBe(2_300);
    expect(financesOf(b, "2026", TODAY).spentCents).toBe(0);
    expect(financesOf(b, "2027-03", TODAY).bars.map((x) => [x.outCents, x.outPlannedCents])).toEqual([[0, 0], [0, 0], [1_300, 0], [1_000, 0], [0, 1_000], [0, 1_000]]);
  });
  it("un mois sans rien donne zéro partout", () => {
    const f = financesOf(books(), "2027-03", TODAY);
    expect([f.receivedCents, f.vatCents, f.spentCents, f.toReceiveCents, f.toPayCents]).toEqual([0, 0, 0, 0, 0]);
    expect(f.bars.every((x) => x.inCents === 0 && x.outPlannedCents === 0)).toBe(true);
  });
  it("ce qui est en retard est attendu ce mois-ci dans le graphique", () => {
    const f = financesOf(books({ invoices: [invoice({ status: "emise", dueOn: "2027-01-05", paidOn: undefined })] }), "2027-03", TODAY);
    expect(f.bars.map((x) => x.inPlannedCents)).toEqual([0, 0, 0, 10_000, 0, 0]);
  });
  it("chaque total est la somme de ses lignes", async () => {
    const { me } = await hub();
    const f = await me.query(api.finances.overview, { period: dayInParis(Date.now()).slice(0, 4) });
    const sum = (r: { cents: number }[]) => r.reduce((a, x) => a + x.cents, 0);
    expect([sum(f.received), sum(f.spent), sum(f.toReceive), sum(f.late), sum(f.toPay)]).toEqual([f.receivedCents, f.spentCents, f.toReceiveCents, f.lateCents, f.toPayCents]);
    expect(f.lateCents).toBeGreaterThan(0);
  });
});

describe("marge par événement", () => {
  it("compte l'acompte gardé et les factures déjà dues d'un événement annulé", async () => {
    const { t, me, userId } = await hub();
    const before = await t.run(async (ctx) => {
      const e = (await ctx.db.query("events").collect()).find((x) => x.name === "Anniversaire de Mariam")!;
      const paid = (await ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", e._id)).collect()).filter((i) => i.status === "payee");
      await cancelEvent(ctx, e._id, undefined, { by: "equipe", userId });
      const billed = (await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", e._id)).collect()).filter((o) => o.status === "facture");
      return { id: e._id, month: e.date.slice(0, 7), ht: paid.reduce((a, i) => a + signedHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp }), 0), vendors: billed.reduce((a, o) => a + (o.invoice?.cents ?? 0), 0) };
    });
    const f = await me.query(api.finances.overview, { period: before.month });
    const row = f.margins.find((m) => m._id === before.id)!;
    expect(before.ht).toBeGreaterThan(0);
    expect(row).toMatchObject({ status: "annule", plannedMarginCents: null, salesHtCents: before.ht, vendorsCents: before.vendors, realMarginCents: before.ht - before.vendors });
    expect(f.late).toEqual([]);
  });
  it("un devis non signé est montré sans être compté", async () => {
    const { t, me } = await hub();
    const e = await t.run(async (ctx) => (await ctx.db.query("events").collect()).find((x) => x.status === "option")!);
    const f = await me.query(api.finances.overview, { period: e.date.slice(0, 7) });
    expect(f.margins.find((m) => m._id === e._id)?.counted).toBe(false);
  });
});

describe("dépenses", () => {
  const today = dayInParis(Date.now());
  it("s'ajoute, se modifie, se supprime et s'annule", async () => {
    const { me } = await hub();
    const period = today.slice(0, 7);
    const base = (await me.query(api.finances.overview, { period })).spentCents;
    const { value: id } = await me.mutation(api.finances.saveExpense, { label: "  Nappes  ", category: "Fournitures", cents: 4_250, on: today });
    expect((await me.query(api.finances.overview, { period })).spentCents).toBe(base + 4_250);
    await me.mutation(api.finances.saveExpense, { id, label: "Nappes blanches", category: "Fournitures", cents: 5_000, on: today });
    expect(await me.query(api.finances.expense, { id })).toMatchObject({ label: "Nappes blanches", cents: 5_000 });
    const { undoId } = await me.mutation(api.finances.removeExpense, { id });
    expect(await me.query(api.finances.expense, { id })).toBeNull();
    await me.mutation(api.undo.run, { undoId: undoId! });
    expect((await me.query(api.finances.overview, { period })).spentCents).toBe(base + 5_000);
  });
  it("refuse un montant nul, une date future ou impossible", async () => {
    const { me } = await hub(false);
    const ok = { label: "Nappes", category: "Fournitures", cents: 100, on: today };
    for (const bad of [{ cents: 0 }, { cents: -5 }, { cents: 1.5 }, { on: addDays(today, 1) }, { on: "2027-02-31" }, { label: "  " }, { category: "Inconnue" }]) await expect(me.mutation(api.finances.saveExpense, { ...ok, ...bad })).rejects.toThrow();
  });
  it("un lien vers une dépense effacée ou inventée rend « rien »", async () => {
    const { me } = await hub(false);
    expect(await me.query(api.finances.expense, { id: "nimporte" })).toBeNull();
    await expect(me.query(api.finances.overview, { period: "2027-13" })).rejects.toThrow();
  });
});

describe("export comptable", () => {
  it("écrit un fichier français et neutralise les formules", () => {
    const csv = toCsv([["Nom", "Montant"], ["=HYPERLINK(\"x\")", { cents: -123_405 }], ["+33 6", { cents: 7 }], ["@a; b", { cents: 0 }], ["ligne\nsuivante", null], ["  -1", "D-2027-001"]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe("Nom;Montant\r\n\"'=HYPERLINK(\"\"x\"\")\";-1234,05\r\n'+33 6;0,07\r\n\"'@a; b\";0,00\r\n\"ligne\nsuivante\";\r\n'  -1;D-2027-001\r\n");
    expect(csvDay("2027-01-09")).toBe("09/01/2027");
  });
  it("les encaissements exportés font le total affiché, et chaque ligne a toutes ses colonnes", async () => {
    const { t, me } = await hub();
    await t.run(async (ctx) => {
      const i = (await ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "emise")).first())!;
      await payInvoice(ctx, i._id as Id<"invoices">, { on: dayInParis(Date.now()), by: "cheque" }, { by: "equipe" });
    });
    const year = dayInParis(Date.now()).slice(0, 4);
    const month = dayInParis(Date.now()).slice(0, 7);
    for (const period of [year, month, addMonths(month, -1)]) {
      const rows = await me.query(api.finances.exportRows, { period });
      const f = await me.query(api.finances.overview, { period });
      expect(new Set(rows.map((r) => r.length))).toEqual(new Set([14]));
      const cents = (n: number, journal: string) => rows.filter((r) => r[0] === journal).reduce((a, r) => a + (r[n] as { cents: number }).cents, 0);
      expect(cents(8, "Encaissements")).toBe(f.receivedCents);
      expect(cents(7, "Encaissements")).toBe(f.vatCents);
    }
  });
});
