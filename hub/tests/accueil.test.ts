import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { DEFAULT_CLAUSES } from "../shared/defaults";
import { addDays, dayInParis } from "../shared/dates";
import { bicProblem, clauseProblem, companyProblems, deviceLabel, formatIban, ibanProblem, phoneProblem, siretProblem, vatProblem } from "../shared/identity";
import { hub } from "./support";

const today = dayInParis(Date.now());

describe("accueil", () => {
  it("met le plus urgent en premier, sans doublon, et chaque ligne mène quelque part", async () => {
    const { me } = await hub();
    const h = await me.query(api.home.today, {});
    expect(h.todos.length).toBeGreaterThan(6);
    expect(new Set(h.todos.map((t) => t.id)).size).toBe(h.todos.length);
    expect(h.todos.every((t) => t.href.startsWith("/") && t.button && t.title)).toBe(true);
    expect(h.todos.map((t) => t.rank)).toEqual(h.todos.map((t) => t.rank).sort((a, b) => a - b));
    expect(h.todos[0].title).toContain("en retard");
    expect(h.todos.filter((t) => t.title.startsWith("Répondre"))).toHaveLength(3);
    expect(h.todos.filter((t) => t.title.startsWith("Terminer le dossier"))).toHaveLength(1);
    expect(h.guide).toBeNull();
  });
  it("coche une étape, et l'annule", async () => {
    const { t, me } = await hub();
    const task = await t.run(async (ctx) => (await ctx.db.query("tasks").withIndex("by_due", (q) => q.eq("doneAt", undefined)).first())!);
    const { undoId } = await me.mutation(api.home.finishTask, { id: task._id });
    expect((await t.run((ctx) => ctx.db.get(task._id)))?.doneAt).toBeTypeOf("number");
    await me.mutation(api.undo.run, { undoId: undoId! });
    expect((await t.run((ctx) => ctx.db.get(task._id)))?.doneAt).toBeUndefined();
  });
  it("les week-ends disent qui occupe la date", async () => {
    const { t, me } = await hub();
    const e = await t.run(async (ctx) => (await ctx.db.query("events").collect()).find((x) => x.name === "Anniversaire de Mariam")!);
    const { weekends } = await me.query(api.home.today, {});
    const days = weekends.flat().filter((d) => d !== null);
    expect(days.find((d) => d.date === e.date)).toMatchObject({ state: "reserve", label: "Anniversaire de Mariam" });
    expect(days.every((d) => d.date >= today && d.date < addDays(today, 90))).toBe(true);
  });
  it("le premier jour, le guide se coche tout seul puis disparaît", async () => {
    const { t, me } = await hub(false);
    const state = async () => Object.fromEntries(((await me.query(api.home.today, {})).guide ?? []).map((g) => [g.key, g.done]));
    expect(await state()).toMatchObject({ entreprise: false, contrat: false, catalogue: false });
    expect((await me.query(api.home.today, {})).todos).toEqual([]);
    await me.mutation(api.settings.saveCompany, { companyName: "Aïssa Events", ownerName: "Aïssa", address: "1 rue de l'Exemple", postalCode: "77184", city: "Émerainville", siret: "73282932000074", vatNumber: "", legalForm: "", email: "a@example.com", phone: "0199001234", website: "", iban: "FR1420041010050500013M02606", bic: "" });
    await me.mutation(api.settings.reviewContract, {});
    await me.mutation(api.catalog.importCatalogue2026, {});
    expect(await state()).toMatchObject({ entreprise: true, contrat: true, catalogue: true });
    await me.mutation(api.settings.showGuide, { show: false });
    expect((await me.query(api.home.today, {})).guide).toBeNull();
    expect((await t.run((ctx) => ctx.db.query("settings").collect())).length).toBe(1);
  });
});

describe("réglages", () => {
  it("contrôle SIRET, TVA, IBAN, BIC et téléphone", () => {
    expect(siretProblem("732 829 320 00074")).toBeNull();
    expect(siretProblem("732 829 320 00075")).toBeTruthy();
    expect(siretProblem("123")).toBeTruthy();
    expect(vatProblem("FR44 732829320", "732 829 320 00074")).toBeNull();
    expect(vatProblem("FR45 732829320", "732 829 320 00074")).toBeTruthy();
    expect(vatProblem("FR44 732829320", "552 100 554 00000")).toContain("SIRET");
    expect(ibanProblem("FR14 2004 1010 0505 0001 3M02 606")).toBeNull();
    expect(ibanProblem("FR14 2004 1010 0505 0001 3M02 607")).toBeTruthy();
    expect(ibanProblem("FR14 2004")).toContain("27");
    expect(formatIban("FR1420041010050500013M02606")).toBe("FR14 2004 1010 0505 0001 3M02 606");
    expect([bicProblem("PSSTFRPPPAR"), bicProblem("ABC"), phoneProblem("06 39 98 12 34"), phoneProblem("06 39")].map(Boolean)).toEqual([false, true, false, true]);
  });
  it("ne recontrôle pas un champ inchangé, mais recontrôle la TVA si le SIRET change", () => {
    const c = { companyName: "A", ownerName: "A", address: "", postalCode: "", city: "", siret: "732 829 320 00074", vatNumber: "FR44 732829320", legalForm: "", email: "a@b.fr", phone: "", website: "", iban: "FR00 1", bic: "" };
    expect(companyProblems(c, c)).toEqual({});
    expect(companyProblems({ ...c, siret: "55210055400013" }, c)).toHaveProperty("vatNumber");
  });
  it("les articles protégés restent intacts, une valeur automatique abîmée est refusée", async () => {
    const { me } = await hub();
    const fixed = DEFAULT_CLAUSES.map((c, i) => (i === 0 ? { ...c, body: "Autre chose" } : c));
    await expect(me.mutation(api.settings.saveClauses, { clauses: fixed })).rejects.toThrow(/protégés/);
    await expect(me.mutation(api.settings.saveClauses, { clauses: DEFAULT_CLAUSES.filter((c) => !c.fixed) })).rejects.toThrow(/protégés/);
    await expect(me.mutation(api.settings.saveClauses, { clauses: DEFAULT_CLAUSES.map((c) => (c.key === "lieu" ? { ...c, body: "{{capacitee}} personnes" } : c)) })).rejects.toThrow(/Espace Events/);
    await me.mutation(api.settings.saveClauses, { clauses: [...DEFAULT_CLAUSES, { key: "photo", title: "Photos", body: "Avec votre accord.", fixed: false }] });
    expect((await me.query(api.settings.get, {})).clauses).toHaveLength(DEFAULT_CLAUSES.length + 1);
    await me.mutation(api.settings.resetClauses, {});
    expect((await me.query(api.settings.get, {})).clauses).toEqual(DEFAULT_CLAUSES);
    expect(clauseProblem("Le solde, {{solde_jours}} jours avant.")).toBeNull();
    expect(clauseProblem("Le solde, {solde_jours} jours avant.")).toBeTruthy();
  });
  it("refuse des conditions impossibles", async () => {
    const { me } = await hub();
    const ok = { depositPct: 30, balanceDays: 10, quoteValidityDays: 20, cautionCents: 0, extraHourCents: 0, capacity: 60, vatMode: "franchise" as const, vatRateBp: 2000 };
    await me.mutation(api.settings.saveTerms, ok);
    for (const bad of [{ depositPct: 101 }, { depositPct: 12.5 }, { quoteValidityDays: 0 }, { cautionCents: -1 }, { capacity: 0 }, { vatRateBp: 1234 }]) await expect(me.mutation(api.settings.saveTerms, { ...ok, ...bad })).rejects.toThrow();
  });
  it("sans messagerie, l'état le dit sans montrer de clé", async () => {
    const { me } = await hub();
    const c = await me.query(api.settings.connections, {});
    expect(c.mail).toMatchObject({ ready: false, from: null });
    await expect(me.mutation(api.settings.testMail, {})).rejects.toThrow(/branchée/);
  });
  it("reconnaît un appareil", () => {
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")).toBe("Chrome sur Mac");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari sur iPhone");
    expect(deviceLabel(undefined)).toBe("Appareil inconnu");
  });
});
