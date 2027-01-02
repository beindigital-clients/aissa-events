import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { addDays, today } from "../shared/dates";
import { ROOMS } from "../shared/labels";
import { hub, type T } from "./support";

const find = (t: T, name: string) => t.run(async (ctx) => (await ctx.db.query("events").collect()).find((e) => e.name.includes(name))!);
const visit = { name: "Nadia", startTime: "10:00", endTime: "11:00" };

describe("calendrier", () => {
  it("une visite se crée, se déplace, s'annule et se rétablit", async () => {
    const { me } = await hub();
    const date = addDays(today(), 3);
    const { value: id } = await me.mutation(api.events.saveVisit, { ...visit, date });
    const later = addDays(today(), 5);
    await me.mutation(api.events.saveVisit, { ...visit, id, date: later });
    expect((await me.query(api.events.entry, { id }))?.event).toMatchObject({ name: "Visite, Nadia", date: later, status: "confirme" });
    await me.mutation(api.requests.setVisit, { eventId: id, status: "annule" });
    expect((await me.query(api.events.month, { month: later.slice(0, 7) })).some((e) => e._id === id)).toBe(false);
    await me.mutation(api.requests.setVisit, { eventId: id, status: "confirme" });
    expect((await me.query(api.events.month, { month: later.slice(0, 7) })).some((e) => e._id === id)).toBe(true);
  });
  it("refuse une visite passée ou à l'envers", async () => {
    const { me } = await hub();
    await expect(me.mutation(api.events.saveVisit, { ...visit, date: addDays(today(), -1) })).rejects.toThrow("déjà passé");
    await expect(me.mutation(api.events.saveVisit, { ...visit, date: today(), startTime: "12:00" })).rejects.toThrow("après l'heure de début");
  });
  it("une visite liée à une demande fait avancer la demande", async () => {
    const { t, me } = await hub();
    const requestId = await t.run(async (ctx) => (await ctx.db.query("requests").collect()).find((r) => r.name === "Nadia B.")!._id);
    await me.mutation(api.events.saveVisit, { ...visit, date: addDays(today(), 2), requestId });
    expect(await t.run(async (ctx) => (await ctx.db.get(requestId))?.status)).toBe("visite");
  });
  it("une période bloquée empêche une signature, puis se débloque d'un coup", async () => {
    const { t, me } = await hub();
    const wedding = await find(t, "Mariage");
    await me.mutation(api.events.block, { from: addDays(wedding.date, -1), to: addDays(wedding.date, 1), reason: "Congés" });
    const { signQuote } = await import("../convex/model/engine");
    await expect(t.run((ctx) => signQuote(ctx, wedding.quoteId!, { name: "Inès", way: "papier" }, { by: "equipe" }))).rejects.toThrow("bloqué");
    const blocked = await find(t, "Congés");
    expect((await me.query(api.events.entry, { id: blocked._id }))?.run).toHaveLength(3);
    expect((await me.mutation(api.events.unblock, { id: blocked._id, all: true })).value).toBe(3);
    await t.run((ctx) => signQuote(ctx, wedding.quoteId!, { name: "Inès", way: "papier" }, { by: "equipe" }));
  });
  it("une date réservée ne se bloque pas", async () => {
    const { t, me } = await hub();
    const e = await find(t, "Salma");
    await expect(me.mutation(api.events.block, { from: e.date, to: e.date })).rejects.toThrow("déjà réservé");
  });
  it("un jour bloqué n'apparaît ni au planning ni aux terminés", async () => {
    const { t, me } = await hub();
    await me.mutation(api.events.block, { from: addDays(today(), 1), to: addDays(today(), 1) });
    expect((await me.query(api.events.planning, {})).some((e) => e.name === "Date bloquée")).toBe(false);
    await t.run(async (ctx) => { for (const e of await ctx.db.query("events").collect()) if (e.kind === "blocage") await ctx.db.patch(e._id, { status: "termine" }); });
    expect((await me.query(api.events.done, {})).finished.map((e) => e.name)).toEqual(["Anniversaire d'Idriss"]);
  });
});

describe("états des lieux et caution", () => {
  it("se signe complet, puis ne change plus ; la retenue proposée suit les dégâts", async () => {
    const { t, me } = await hub();
    const { _id: eventId } = await find(t, "Mariam");
    const at = { eventId, phase: "sortie" as const };
    await me.mutation(api.inventories.setRoom, { ...at, key: "verriere", state: "probleme", costCents: 12_000 });
    await expect(me.mutation(api.inventories.sign, { ...at, name: "Mariam" })).rejects.toThrow("Il reste à vérifier");
    await me.mutation(api.inventories.restOk, at);
    await expect(me.mutation(api.inventories.sign, { ...at, name: "Mariam" })).rejects.toThrow("Décrivez le problème");
    await me.mutation(api.inventories.setRoom, { ...at, key: "verriere", state: "probleme", note: "Vitre fêlée" });
    await me.mutation(api.inventories.sign, { ...at, name: "Mariam" });
    await expect(me.mutation(api.inventories.restOk, at)).rejects.toThrow("signé");
    const d = await me.query(api.dossier.get, { id: eventId });
    expect(d?.sortie?.rooms.map((r) => r.key)).toEqual(ROOMS.map((r) => r.key));
    expect(d?.suggestedKeepCents).toBe(12_000);
  });
  it("la retenue doit être motivée, plafonnée, et entre dans le bilan", async () => {
    const { t, me } = await hub();
    const { _id: id } = await find(t, "Idriss");
    const before = (await me.query(api.dossier.get, { id }))!.bilan!.realMarginCents;
    await expect(me.mutation(api.dossier.returnCaution, { id, keptCents: 4_500, on: today() })).rejects.toThrow("Expliquez");
    await expect(me.mutation(api.dossier.returnCaution, { id, keptCents: 60_000, reason: "x", on: today() })).rejects.toThrow("plus que la caution");
    await me.mutation(api.dossier.returnCaution, { id, keptCents: 4_500, reason: "Chaise cassée", on: today() });
    expect((await me.query(api.dossier.get, { id }))!.bilan!.realMarginCents).toBe(before + 4_500);
    await me.mutation(api.dossier.reopenCaution, { id });
    expect((await me.query(api.dossier.get, { id }))!.event.caution).toMatchObject({ status: "recue", keptCents: 0 });
  });
  it("sans messagerie, la demande d'assurance donne le texte à envoyer soi-même", async () => {
    const { t, me } = await hub();
    const { _id: id } = await find(t, "Salma");
    const { value } = await me.mutation(api.dossier.askInsurance, { id });
    expect(value.sent).toBe(false);
    expect(value.text).toContain("/espace/");
  });
});

describe("suivi, déroulé, bilan", () => {
  it("le solde ne se coche pas tant que la facture attend", async () => {
    const { t, me } = await hub();
    const e = await find(t, "Salma");
    const task = await t.run(async (ctx) => (await ctx.db.query("tasks").withIndex("by_event", (q) => q.eq("eventId", e._id)).collect()).find((x) => x.key === "solde")!);
    await expect(me.mutation(api.dossier.setTask, { id: task._id, done: true })).rejects.toThrow("toute seule");
  });
  it("le même nombre d'invités confirme, un autre appelle une modification", async () => {
    const { t, me } = await hub();
    const e = await find(t, "Afterwork");
    await me.mutation(api.dossier.saveChoices, { id: e._id, guests: e.guests });
    let d = (await me.query(api.dossier.get, { id: e._id }))!;
    expect(d.tasks.find((x) => x.key === "invites")?.doneAt).toBeDefined();
    await me.mutation(api.dossier.saveChoices, { id: e._id, guests: e.guests + 4 });
    d = (await me.query(api.dossier.get, { id: e._id }))!;
    expect(d.actions.some((x) => x.kind === "invites")).toBe(true);
    expect(d.tasks.find((x) => x.key === "invites")?.doneAt).toBeUndefined();
  });
  it("une étape de nuit se range en fin de déroulé, puis se déplace", async () => {
    const { t, me } = await hub();
    const { _id: eventId } = await find(t, "Salma");
    const add = (time: string, label: string) => me.mutation(api.dossier.saveRunStep, { eventId, time, label, who: "", key: false });
    await add("00:30", "Dernière danse");
    await add("19:30", "Cocktail");
    const run = async () => (await me.query(api.dossier.get, { id: eventId }))!.run;
    let r = await run();
    expect(r.map((s) => s.time)).toEqual(["14:00", "14:30", "17:00", "18:00", "19:00", "19:30", "20:30", "22:00", "00:30", "01:00"]);
    await me.mutation(api.dossier.moveRunStep, { id: r[0]._id, by: 1 });
    r = await run();
    expect(r.slice(0, 2).map((s) => s.time)).toEqual(["14:30", "14:00"]);
  });
  it("le bilan conclu fige les dépenses, et se rouvre", async () => {
    const { t, me } = await hub();
    const { _id: id } = await find(t, "Idriss");
    const expense = { eventId: id, label: "Taxi", category: "Transport", cents: 2_000, on: today() };
    await me.mutation(api.dossier.saveExpense, expense);
    await me.mutation(api.dossier.closeReview, { id });
    await expect(me.mutation(api.dossier.saveExpense, expense)).rejects.toThrow("conclu");
    await me.mutation(api.dossier.reopenReview, { id });
    await me.mutation(api.dossier.saveExpense, expense);
    const upcoming = await find(t, "Salma");
    await expect(me.mutation(api.dossier.closeReview, { id: upcoming._id })).rejects.toThrow("après l'événement");
  });
  it("annuler libère la date, et une personne de l'équipe ne peut pas le faire", async () => {
    const { t, me, userId } = await hub();
    const e = await find(t, "Salma");
    await t.run((ctx) => ctx.db.patch(userId, { role: "equipe" }));
    await expect(me.mutation(api.dossier.cancel, { id: e._id })).rejects.toThrow("administre");
    await t.run((ctx) => ctx.db.patch(userId, { role: "admin" }));
    const { undoId } = await me.mutation(api.dossier.cancel, { id: e._id, reason: "Report" });
    expect((await me.query(api.events.slot, { date: e.date })).booked).toEqual([]);
    await expect(me.mutation(api.dossier.saveNotes, { id: e._id, notes: "À rappeler" })).resolves.toBeTruthy();
    expect(undoId).not.toBeNull();
  });
  it("une adresse inconnue rend « rien », sans erreur", async () => {
    const { me } = await hub();
    expect(await me.query(api.dossier.get, { id: "nimporte-quoi" })).toBeNull();
    expect(await me.query(api.events.entry, { id: "x" as Id<"events"> })).toBeNull();
  });
});
