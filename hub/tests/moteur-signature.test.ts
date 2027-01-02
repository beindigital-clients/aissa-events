/** Le moteur : signature, factures, modification, annulation, retour arrière. Chaque cas vérifie que devis, événement, factures et commandes s'accordent. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import { addDays, dayInParis } from "../shared/dates";
import type { Draft } from "../convex/quotes";
import { hub } from "./support";

const today = dayInParis(Date.now());
type Hub = Awaited<ReturnType<typeof hub>>;
afterEach(() => vi.useRealTimers());

/** Un hub vide, avec trois prestataires, un client et un devis prêt à partir. */
async function start() {
  const h = await hub(false);
  const ids = await h.t.run(async (ctx) => {
    const traiteur = await ctx.db.insert("vendors", { name: "Traiteur", trade: "Traiteur" });
    const dj = await ctx.db.insert("vendors", { name: "DJ", trade: "Musique" });
    const item = (name: string, priceCents: number, costCents: number, vendorId?: Id<"vendors">) => ctx.db.insert("catalogItems", { name, category: "Autre", unit: "personne", priceCents, costCents, source: vendorId ? "prestataire" : "maison", vendorId, order: 1 });
    return { traiteur, dj, repas: await item("Repas", 3000, 1900, traiteur), son: await item("DJ", 40000, 28000, dj), lieu: await item("Lieu", 79000, 14000), client: await ctx.db.insert("clients", { name: "Mariam", kind: "particulier", email: "mariam@example.com" }) };
  });
  const line = (key: string, itemId: Id<"catalogItems">, name: string, qty: number, priceCents: number) => ({ key, itemId, name, unit: "personne", qty, priceCents });
  const draft = (over: Partial<Draft> = {}): Draft => ({
    clientId: ids.client, eventName: "Anniversaire de Mariam", eventType: "Anniversaire", eventDate: addDays(today, 60), startTime: "18:00", endTime: "02:00", guests: 40, venue: "espace",
    lines: [line("a", ids.lieu, "Lieu", 1, 79000), line("b", ids.repas, "Repas", 40, 3000)], discountCents: 0, vatMode: "assujetti", depositPct: 50, balanceDays: 15, cautionCents: 50000, validUntil: addDays(today, 30), clauses: [], ...over,
  });
  const create = async (over: Partial<Draft> = {}) => (await h.me.mutation(api.quotes.save, { draft: draft(over) })).value.id;
  const sent = async (over: Partial<Draft> = {}) => {
    const id = await create(over);
    await h.me.mutation(api.quotes.send, { id });
    return id;
  };
  const signed = async (over: Partial<Draft> = {}) => {
    const id = await sent(over);
    const { value: eventId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: today });
    return { id, eventId };
  };
  return { ...h, ids, line, draft, create, sent, signed };
}
const state = (h: Hub, eventId: Id<"events">) =>
  h.t.run(async (ctx) => {
    const by = <T extends "invoices" | "orders" | "tasks">(table: T) => ctx.db.query(table).withIndex("by_event", (q) => (q as unknown as { eq: (f: string, v: unknown) => never }).eq("eventId", eventId)).collect() as Promise<Doc<T>[]>;
    return { event: (await ctx.db.get(eventId))!, invoices: await by("invoices"), orders: await by("orders"), tasks: await by("tasks") };
  });
const billed = (l: Doc<"invoices">[]) => l.filter((i) => i.status !== "annulee").reduce((a, i) => a + i.amountCents, 0);
const of = (l: Doc<"invoices">[], kind: string) => l.find((i) => i.kind === kind && i.status !== "annulee")!;

/** Prépare une modification à partir du dossier, puis l'accepte sur papier. */
async function amend(h: Awaited<ReturnType<typeof start>>, quoteId: Id<"quotes">, change: (t: Doc<"amendments">["after"]) => Partial<Doc<"amendments">["after"]>, accept = true) {
  const e = (await h.me.query(api.amendments.editor, { id: quoteId }))!;
  const { value: id } = await h.me.mutation(api.amendments.save, { quoteId, after: { ...e.current, ...change(e.current) } });
  await h.me.mutation(api.amendments.send, { id });
  if (accept) await h.me.mutation(api.amendments.signPaper, { id, name: "Mariam", day: today });
  return id;
}

describe("envoi et signature", () => {
  it("l'envoi met la date en option, la signature crée factures, commandes et préparation", async () => {
    const h = await start();
    const id = await h.sent();
    const q = await h.t.run((ctx) => ctx.db.get(id));
    expect(q).toMatchObject({ status: "envoye", totalCents: 199000, number: expect.stringMatching(/^D-\d{4}-001$/) });
    expect((await state(h, q!.eventId!)).event.status).toBe("option");
    const { value: eventId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: addDays(today, -2) });
    const s = await state(h, eventId);
    expect(s.event).toMatchObject({ status: "confirme", totalCents: 199000, planned: { internalCents: 14000, vendors: [{ vendorId: h.ids.traiteur, cents: 76000 }] } });
    expect(of(s.invoices, "acompte")).toMatchObject({ amountCents: 99500, status: "emise", dueOn: addDays(today, 7) });
    expect(of(s.invoices, "solde")).toMatchObject({ amountCents: 99500, status: "prevue", dueOn: addDays(s.event.date, -15) });
    expect(of(s.invoices, "solde").number).toBeUndefined();
    expect(s.orders.map((o) => [o.vendorId, o.totalCents, o.status])).toEqual([[h.ids.traiteur, 76000, "a_envoyer"]]);
    expect(s.tasks.length).toBeGreaterThan(5);
    const sig = (await h.t.run((ctx) => ctx.db.get(id)))!.signature!;
    expect(dayInParis(sig.at)).toBe(addDays(today, -2));
    expect(sig.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("refuse une double signature et une date de signature future", async () => {
    const h = await start();
    const id = await h.sent();
    await expect(h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: addDays(today, 1) })).rejects.toThrow(/futur/);
    await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: today });
    await expect(h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: today })).rejects.toThrow(/déjà signé/);
  });
  it("un prestataire au coût inconnu a quand même sa commande", async () => {
    const h = await start();
    await h.t.run((ctx) => ctx.db.patch(h.ids.son, { costCents: 0 }));
    const { eventId } = await h.signed({ lines: [h.line("d", h.ids.son, "DJ", 1, 40000)] });
    expect((await state(h, eventId)).orders).toMatchObject([{ vendorId: h.ids.dj, totalCents: 0, status: "a_envoyer" }]);
  });
  it("acompte à 0 % ou à 100 %, total nul : pas de facture vide, étapes cochées", async () => {
    const h = await start();
    const none = await state(h, (await h.signed({ depositPct: 0, eventDate: addDays(today, 50) })).eventId);
    expect(none.invoices.map((i) => i.kind)).toEqual(["solde"]);
    expect(none.tasks.find((t) => t.key === "acompte")?.doneAt).toBeDefined();
    const all = await state(h, (await h.signed({ depositPct: 100, eventDate: addDays(today, 52) })).eventId);
    expect(all.invoices.map((i) => i.kind)).toEqual(["acompte"]);
    expect(all.tasks.find((t) => t.key === "solde")?.doneAt).toBeDefined();
    const free = await state(h, (await h.signed({ discountCents: 199000, eventDate: addDays(today, 54) })).eventId);
    expect(free.invoices).toEqual([]);
  });
  it("arrondis et remise : acompte et solde font toujours le total", async () => {
    const h = await start();
    for (const [n, pct, discountCents] of [[1, 33, 1], [2, 30, 4999], [3, 50, 7]] as const) {
      const s = await state(h, (await h.signed({ depositPct: pct, discountCents, lines: [h.line("a", h.ids.repas, "Repas", 33.33, 3333)], eventDate: addDays(today, 60 + n * 3) })).eventId);
      expect(s.event.totalCents).toBe(Math.round(33.33 * 3333) - discountCents);
      expect(billed(s.invoices)).toBe(s.event.totalCents);
      expect(s.invoices.every((i) => Number.isInteger(i.amountCents))).toBe(true);
    }
  });
});

describe("dates", () => {
  it("deux devis le même jour restent en option ; le premier signé réserve la date", async () => {
    const h = await start();
    const first = await h.sent();
    const second = await h.sent({ eventName: "Autre fête" });
    await h.me.mutation(api.quotes.signPaper, { id: first, name: "Mariam", day: today });
    await expect(h.me.mutation(api.quotes.signPaper, { id: second, name: "Awa", day: today })).rejects.toThrow(/déjà réservé/);
    await expect(h.sent({ eventName: "Troisième" })).rejects.toThrow(/Date déjà prise/);
  });
  it("même jour, horaires séparés ou autre lieu : accepté", async () => {
    const h = await start();
    await h.signed({ startTime: "18:00", endTime: "02:00" });
    await h.signed({ startTime: "09:00", endTime: "17:00", eventName: "Séminaire" });
    await h.signed({ venue: "exterieur", venueAddress: "Mairie", eventName: "Dehors" });
  });
  it("une fête qui finit à 5 h bloque le petit matin du lendemain, pas l'après-midi", async () => {
    const h = await start();
    const day = addDays(today, 60);
    await h.signed({ eventDate: day, startTime: "20:00", endTime: "05:00" });
    await expect(h.signed({ eventDate: addDays(day, 1), startTime: "04:00", endTime: "12:00" })).rejects.toThrow(/déjà/);
    await h.signed({ eventDate: addDays(day, 1), startTime: "14:00", endTime: "22:00" });
  });
});

describe("modification après signature", () => {
  it("à la hausse : la différence va sur le solde, la commande envoyée repart", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const order = (await state(h, eventId)).orders[0];
    await h.t.run((ctx) => ctx.db.patch(order._id, { status: "confirmee", sentAt: 1, confirmedAt: 2 }));
    await amend(h, id, (t) => ({ guests: 46, lines: t.lines.map((l) => (l.key === "b" ? { ...l, qty: 46 } : l)) }));
    const s = await state(h, eventId);
    expect(s.event).toMatchObject({ totalCents: 217000, guests: 46 });
    expect(of(s.invoices, "solde").amountCents).toBe(117500);
    expect(billed(s.invoices)).toBe(217000);
    expect(s.orders).toHaveLength(1);
    expect(s.orders[0]).toMatchObject({ totalCents: 46 * 1900, status: "a_envoyer", changed: true });
    expect(s.orders[0].sentAt).toBeUndefined();
    expect((await h.t.run((ctx) => ctx.db.get(id)))!.totalCents).toBe(199000);
  });
  it("sans effet sur un prestataire, sa commande ne bouge pas", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    await h.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("orders").first())!._id, { status: "confirmee" }));
    await amend(h, id, (t) => ({ lines: [...t.lines, h.line("d", h.ids.son, "DJ", 1, 40000)] }));
    const s = await state(h, eventId);
    expect(s.orders.map((o) => [o.vendorId, o.status])).toEqual([[h.ids.traiteur, "confirmee"], [h.ids.dj, "a_envoyer"]]);
  });
  it("à la baisse au-delà du solde prévu : solde annulé, avoir pour le reste", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    await amend(h, id, (t) => ({ lines: t.lines.filter((l) => l.key === "a") }));
    const s = await state(h, eventId);
    expect(s.event.totalCents).toBe(79000);
    expect(s.invoices.find((i) => i.kind === "solde")?.status).toBe("annulee");
    const credit = of(s.invoices, "avoir");
    expect(credit).toMatchObject({ amountCents: -20500, status: "emise", refInvoiceId: of(s.invoices, "acompte")._id });
    expect(billed(s.invoices)).toBe(79000);
    expect(s.orders[0].status).toBe("annulee");
  });
  it("solde émis : complément à la hausse ; avoir déduit du paiement à la baisse", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const solde = of((await state(h, eventId)).invoices, "solde")._id;
    await h.me.mutation(api.invoices.issue, { id: solde, send: false });
    await amend(h, id, (t) => ({ lines: [...t.lines, h.line("d", h.ids.son, "DJ", 1, 40000)] }));
    let s = await state(h, eventId);
    expect(of(s.invoices, "complement")).toMatchObject({ amountCents: 40000, status: "emise" });
    await h.me.mutation(api.invoices.pay, { id: of(s.invoices, "complement")._id, on: today, by: "virement" });
    await amend(h, id, () => ({ discountCents: 5000 }));
    s = await state(h, eventId);
    expect(of(s.invoices, "avoir")).toMatchObject({ amountCents: -5000, refInvoiceId: solde });
    expect(billed(s.invoices)).toBe(s.event.totalCents);
    expect((await h.me.query(api.invoices.get, { id: solde }))!.owedCents).toBe(94500);
    await h.me.mutation(api.invoices.pay, { id: solde, on: today, by: "virement" });
    s = await state(h, eventId);
    expect(of(s.invoices, "avoir").status).toBe("payee");
    await h.me.mutation(api.invoices.unpay, { id: solde });
    s = await state(h, eventId);
    expect([of(s.invoices, "avoir").status, of(s.invoices, "solde").status]).toEqual(["emise", "emise"]);
  });
  it("solde payé : l'avoir reste à rembourser", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const solde = of((await state(h, eventId)).invoices, "solde")._id;
    await h.me.mutation(api.invoices.pay, { id: of((await state(h, eventId)).invoices, "acompte")._id, on: today, by: "carte" });
    await h.me.mutation(api.invoices.pay, { id: solde, on: today, by: "carte" });
    await amend(h, id, () => ({ discountCents: 10000 }));
    const s = await state(h, eventId);
    expect(of(s.invoices, "avoir")).toMatchObject({ amountCents: -10000, status: "emise", refInvoiceId: solde });
    expect(s.tasks.find((t) => t.key === "solde")?.doneAt).toBeDefined();
  });
  it("commande déjà facturée : seul le supplément est commandé, sans double compte ensuite", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    await h.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("orders").first())!._id, { status: "facture" }));
    const qty = (n: number) => (t: Doc<"amendments">["after"]) => ({ lines: t.lines.map((l) => (l.key === "b" ? { ...l, qty: n } : l)) });
    await amend(h, id, qty(45));
    expect((await state(h, eventId)).orders.map((o) => o.totalCents)).toEqual([76000, 9500]);
    await amend(h, id, qty(48));
    expect((await state(h, eventId)).orders.map((o) => o.totalCents)).toEqual([76000, 15200]);
    await amend(h, id, qty(40));
    expect((await state(h, eventId)).orders.map((o) => o.status)).toEqual(["facture", "annulee"]);
  });
  it("changement de date : préparation, solde et commandes suivent ; une date prise est refusée", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const other = addDays(today, 90);
    await h.signed({ eventDate: other, eventName: "Déjà là" });
    await expect(amend(h, id, () => ({ date: other }))).rejects.toThrow(/Date déjà prise/);
    const own = await h.t.run((ctx) => ctx.db.insert("tasks", { eventId, label: "Appeler la fleuriste", dueOn: addDays(today, 50), who: "Aïssa", order: 99 }));
    const date = addDays(today, 100);
    await amend(h, id, () => ({ date, startTime: "14:00", endTime: "23:00" }));
    const s = await state(h, eventId);
    expect(s.event).toMatchObject({ date, startTime: "14:00", endTime: "23:00" });
    expect(of(s.invoices, "solde")).toMatchObject({ dueOn: addDays(date, -15), issueOn: addDays(date, -30) });
    expect(s.tasks.find((t) => t.key === "deroule")?.dueOn).toBe(addDays(date, -3));
    expect(s.tasks.find((t) => t._id === own)?.dueOn).toBe(addDays(today, 90));
    expect(s.orders[0].neededOn).toBe(date);
  });
  it("le nombre annoncé par le client reste à traiter si la modification l'ignore", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    await h.t.run((ctx) => ctx.db.patch(eventId, { choices: { guests: 46 } }));
    expect((await h.me.query(api.amendments.editor, { id }))!.start).toMatchObject({ guests: 46, lines: [{ qty: 1 }, { qty: 46 }] });
    await amend(h, id, () => ({ discountCents: 1000 }));
    expect((await state(h, eventId)).event.choices.guests).toBe(46);
    await amend(h, id, () => ({ guests: 46 }));
    const s = await state(h, eventId);
    expect(s.event.choices.guests).toBeUndefined();
    expect(s.tasks.find((t) => t.key === "invites")?.doneAt).toBeDefined();
  });
  it("une proposition préparée sur un ancien dossier n'est plus acceptable", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const first = await amend(h, id, () => ({ discountCents: 1000 }), false);
    await h.t.run(async (ctx) => {
      const e = (await ctx.db.get(eventId))!;
      await ctx.db.patch(eventId, { lines: e.lines.map((l) => ({ ...l, name: `${l.name} bis` })) });
    });
    await expect(h.me.mutation(api.amendments.signPaper, { id: first, name: "M", day: today })).rejects.toThrow(/a changé depuis/);
  });
  it("rien ne change : l'envoi est refusé ; une nouvelle proposition retire la précédente", async () => {
    const h = await start();
    const { id } = await h.signed();
    await expect(amend(h, id, () => ({}))).rejects.toThrow(/Rien ne change/);
    const first = await amend(h, id, () => ({ discountCents: 1000 }), false);
    await amend(h, id, () => ({ discountCents: 2000 }), false);
    expect((await h.t.run((ctx) => ctx.db.get(first)))!.status).toBe("annule");
  });
});

describe("avoirs", () => {
  it("avoir total sur une facture impayée : les deux s'annulent, la facture corrigée est prête", async () => {
    const h = await start();
    const { eventId } = await h.signed();
    const acompte = of((await state(h, eventId)).invoices, "acompte");
    const before = JSON.stringify({ ...acompte, status: "" });
    await h.me.mutation(api.invoices.credit, { id: acompte._id, cents: 99500, reason: "adresse à corriger", redo: true });
    const s = await state(h, eventId);
    expect(JSON.stringify({ ...s.invoices.find((i) => i._id === acompte._id), status: "" })).toBe(before);
    expect(s.invoices.filter((i) => i.status === "annulee").map((i) => i.amountCents)).toEqual([99500, -99500]);
    expect(of(s.invoices, "acompte")).toMatchObject({ status: "prevue", amountCents: 99500 });
    expect(billed(s.invoices)).toBe(s.event.totalCents);
  });
  it("les avoirs ne dépassent jamais la facture", async () => {
    const h = await start();
    const { eventId } = await h.signed();
    const id = of((await state(h, eventId)).invoices, "acompte")._id;
    await h.me.mutation(api.invoices.pay, { id, on: today, by: "especes" });
    await h.me.mutation(api.invoices.credit, { id, cents: 60000, redo: false });
    await expect(h.me.mutation(api.invoices.credit, { id, cents: 40000, redo: false })).rejects.toThrow(/395/);
  });
});

describe("annulation", () => {
  it("libère la date, annule le prévu, crédite l'impayé une seule fois, garde le payé", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const first = await state(h, eventId);
    await h.me.mutation(api.invoices.pay, { id: of(first.invoices, "acompte")._id, on: today, by: "virement" });
    const solde = of(first.invoices, "solde")._id;
    await h.me.mutation(api.invoices.issue, { id: solde, send: false });
    await amend(h, id, () => ({ discountCents: 9500 }));
    await h.t.run(async (ctx) => {
      const { cancelEvent } = await import("../convex/model/engine");
      await cancelEvent(ctx as never, eventId, "Report", { by: "equipe" });
    });
    const s = await state(h, eventId);
    expect(s.event.status).toBe("annule");
    expect(billed(s.invoices)).toBe(99500);
    expect(s.invoices.filter((i) => i.status === "annulee").reduce((a, i) => a + i.amountCents, 0)).toBe(0);
    expect(s.orders.every((o) => o.status === "annulee")).toBe(true);
    await h.signed({ eventName: "La place est libre" });
  });
  it("un devis refusé libère l'option", async () => {
    const h = await start();
    const id = await h.sent();
    const eventId = (await h.t.run((ctx) => ctx.db.get(id)))!.eventId!;
    await h.me.mutation(api.quotes.refuse, { id, reason: "Trop cher" });
    expect((await state(h, eventId)).event.status).toBe("annule");
    await expect(h.me.mutation(api.quotes.signPaper, { id, name: "M", day: today })).rejects.toThrow(/ne peut plus/);
  });
});

describe("numéros et retour arrière", () => {
  const numbers = (h: Hub) => h.t.run(async (ctx) => (await ctx.db.query("invoices").collect()).flatMap((i) => (i.number ? [Number(i.number.slice(-3))] : [])).sort((a, b) => a - b));
  it("annuler la signature rend tout comme avant, et le numéro de facture se réutilise", async () => {
    const h = await start();
    const id = await h.sent();
    const before = await h.t.run((ctx) => ctx.db.get(id));
    const { undoId, value: eventId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: today });
    await h.me.mutation(api.undo.run, { undoId: undoId! });
    expect(await h.t.run((ctx) => ctx.db.get(id))).toEqual(before);
    const s = await state(h, eventId);
    expect([s.event.status, s.invoices.length, s.orders.length, s.tasks.length]).toEqual(["option", 0, 0, 0]);
    await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: today });
    expect(await numbers(h)).toEqual([1]);
  });
  it("une facture suivie d'une autre ne s'efface plus : la suite reste sans trou", async () => {
    const h = await start();
    const a = await h.sent();
    const b = await h.sent({ eventDate: addDays(today, 70) });
    const first = await h.me.mutation(api.quotes.signPaper, { id: a, name: "A", day: today });
    const second = await h.me.mutation(api.quotes.signPaper, { id: b, name: "B", day: today });
    await expect(h.me.mutation(api.undo.run, { undoId: first.undoId! })).rejects.toThrow(/Une autre modification/);
    await h.me.mutation(api.invoices.issue, { id: of((await state(h, second.value)).invoices, "solde")._id, send: false });
    expect(await numbers(h)).toEqual([1, 2, 3]);
  });
  it("annuler un paiement saisi par erreur rouvre la facture et l'étape", async () => {
    const h = await start();
    const { eventId } = await h.signed();
    const id = of((await state(h, eventId)).invoices, "acompte")._id;
    await expect(h.me.mutation(api.invoices.pay, { id, on: addDays(today, 1), by: "virement" })).rejects.toThrow(/futur/);
    await h.me.mutation(api.invoices.pay, { id, on: today, by: "virement" });
    await expect(h.me.mutation(api.invoices.pay, { id, on: today, by: "virement" })).rejects.toThrow(/déjà réglée/);
    await h.me.mutation(api.invoices.unpay, { id });
    const s = await state(h, eventId);
    expect(of(s.invoices, "acompte")).toMatchObject({ status: "emise" });
    expect(of(s.invoices, "acompte").paidOn).toBeUndefined();
    expect(s.tasks.find((t) => t.key === "acompte")?.doneAt).toBeUndefined();
  });
  it("le solde émis fige les prestations et déduit l'acompte ; une modification ne le touche plus", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const solde = of((await state(h, eventId)).invoices, "solde")._id;
    await h.me.mutation(api.invoices.issue, { id: solde, send: false });
    const issued = await h.t.run((ctx) => ctx.db.get(solde));
    expect(issued!.detail).toMatchObject({ totalCents: 199000, already: [{ label: "Acompte", cents: 99500 }], lines: [{ name: "Lieu" }, { name: "Repas" }] });
    await amend(h, id, () => ({ discountCents: 5000 }));
    expect(await h.t.run((ctx) => ctx.db.get(solde))).toEqual(issued);
  });
});
