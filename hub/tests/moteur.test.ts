import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { hub } from "./support";

describe("données de démonstration", () => {
  it("un devis signé crée acompte, solde, commandes et préparation, et les totaux s'accordent", async () => {
    const { t } = await hub();
    await t.run(async (ctx) => {
      const signed = (await ctx.db.query("quotes").collect()).filter((q) => q.status === "signe");
      expect(signed.length).toBeGreaterThan(3);
      for (const q of signed) {
        const e = await ctx.db.get(q.eventId!);
        const invoices = await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", q.eventId!)).collect();
        expect(invoices.reduce((a, i) => a + i.amountCents, 0)).toBe(e!.totalCents);
        expect((await ctx.db.query("tasks").withIndex("by_event", (x) => x.eq("eventId", q.eventId!)).collect()).length).toBeGreaterThan(5);
      }
    });
  });
  it("les numéros de facture se suivent sans trou", async () => {
    const { t } = await hub();
    const numbers = await t.run(async (ctx) => (await ctx.db.query("invoices").collect()).flatMap((i) => (i.number ? [Number(i.number.slice(-3))] : [])).sort((a, b) => a - b));
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});

describe("accès", () => {
  it("refuse une personne non connectée", async () => {
    const { t } = await hub();
    await expect(t.query(api.nav.counts, {})).rejects.toThrow();
  });
  it("trouve sans accent et dans le désordre", async () => {
    const { me } = await hub();
    const found = await me.query(api.nav.search, { term: "salma henne" });
    expect(found[0]).toMatchObject({ kind: "Événement", label: "Henné de Salma" });
  });
});
