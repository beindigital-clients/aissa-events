import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { CATALOGUE_2026 } from "../convex/model/catalogue2026";
import { acceptAmendment, cancelEvent } from "../convex/model/engine";
import { bilanOf } from "../convex/model/dossier";
import { suggestedDue } from "../convex/orders";
import { paperwork } from "../convex/vendors";
import { addDays, today } from "../shared/dates";
import { hub } from "./support";

type H = Awaited<ReturnType<typeof hub>>;
const item = async (h: H, name: string) => (await h.me.query(api.catalog.list, {})).find((i) => i.name === name)!;
const order = async (h: H, vendor: string, event: string) => (await h.me.query(api.orders.list, {})).find((o) => o.vendorName === vendor && o.event?.name === event)!;
const status = async (h: H, id: Id<"orders">) => (await h.me.query(api.orders.get, { id }))!.order;
const fieldsOf = (i: Awaited<ReturnType<typeof item>>) => ({ name: i.name, category: i.category, description: i.description, unit: i.unit, priceCents: i.priceCents, costCents: i.costCents, source: i.source, vendorId: i.vendorId, stockItemId: i.stockItemId, components: i.components });

describe("catalogue", () => {
  it("calcule le coût d'un pack et la marge hors taxes selon le régime de TVA", async () => {
    const h = await hub();
    const pack = await item(h, "Célébration Premium");
    expect(pack.unitCostCents).toBe(pack.parts.reduce((a, p) => a + p.costCents, 0));
    expect(pack.marginCents).toBe(Math.round(159_000 / 1.2) - pack.unitCostCents);
    await h.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("settings").first())!._id, { vatMode: "franchise" }));
    expect((await item(h, "Célébration Premium")).marginCents).toBe(159_000 - pack.unitCostCents);
  });
  it("refuse un pack qui se contient, même par un autre pack", async () => {
    const h = await hub();
    const [a, b] = [await item(h, "Célébration Classic"), await item(h, "Célébration Premium")];
    await h.me.mutation(api.catalog.update, { id: b._id, ...fieldsOf(b), components: [{ itemId: a._id, qty: 1 }] });
    await expect(h.me.mutation(api.catalog.update, { id: a._id, ...fieldsOf(a), components: [{ itemId: b._id, qty: 1 }] })).rejects.toThrow(/contient déjà/);
    await expect(h.me.mutation(api.catalog.update, { id: a._id, ...fieldsOf(a), components: [{ itemId: a._id, qty: 1 }] })).rejects.toThrow(/contient déjà/);
  });
  it("changer un prix ne touche ni devis ni événement", async () => {
    const h = await hub();
    const before = await h.t.run(async (ctx) => JSON.stringify([await ctx.db.query("quotes").collect(), await ctx.db.query("events").collect()]));
    const dj = await item(h, "DJ professionnel");
    await h.me.mutation(api.catalog.update, { id: dj._id, ...fieldsOf(dj), priceCents: 99_000 });
    expect(await h.t.run(async (ctx) => JSON.stringify([await ctx.db.query("quotes").collect(), await ctx.db.query("events").collect()]))).toBe(before);
  });
  it("importe les vrais prix sans les coûts ni les stocks fictifs, une seule fois", async () => {
    const h = await hub(false);
    await h.me.mutation(api.catalog.importCatalogue2026, {});
    const all = await h.me.query(api.catalog.list, {});
    expect(all).toHaveLength(CATALOGUE_2026.length);
    for (const i of all) {
      expect(i.priceCents).toBe(CATALOGUE_2026.find((x) => x.name === i.name)!.priceCents);
      expect([i.costCents, i.vendorId, i.costMissing]).toEqual([0, undefined, true]);
    }
    const stock = await h.me.query(api.stock.list, {});
    expect(stock.items.length).toBeGreaterThan(5);
    expect(stock.items.every((s) => s.owned === 0 && s.toCount)).toBe(true);
    await expect(h.me.mutation(api.catalog.importCatalogue2026, {})).rejects.toThrow(/contient déjà/);
    // un coût de zéro saisi exprès n'est plus « à renseigner »
    const dj = all.find((i) => i.name === "DJ professionnel")!;
    await h.me.mutation(api.catalog.setCosts, { rows: [{ id: dj._id, costCents: 0 }] });
    expect((await item(h, "DJ professionnel")).costMissing).toBe(false);
  });
});

describe("commandes", () => {
  let h: H;
  beforeEach(async () => {
    h = await hub();
  });
  const send = (id: Id<"orders">) => h.me.mutation(api.orders.send, { id, by: "main", subject: "Commande", body: "Bonjour" });

  it("suit les cinq étapes, dans l'ordre, et revient en arrière", async () => {
    const { _id: id } = await order(h, "Ménage Exemple", "Baptême de Liam");
    await expect(h.me.mutation(api.orders.confirm, { id })).rejects.toThrow();
    await send(id);
    await expect(send(id)).rejects.toThrow(/déjà envoyée/);
    await h.me.mutation(api.orders.confirm, { id });
    await expect(h.me.mutation(api.orders.pay, { id, on: today(), by: "virement" })).rejects.toThrow(/d'abord la facture/);
    await h.me.mutation(api.orders.invoice, { id, ref: "F12", cents: 8_000, dueOn: addDays(today(), 30) });
    await expect(h.me.mutation(api.orders.pay, { id, on: addDays(today(), 1), by: "virement" })).rejects.toThrow(/futur/);
    await expect(h.me.mutation(api.orders.cancel, { id })).rejects.toThrow(/facturée/);
    await h.me.mutation(api.orders.pay, { id, on: today(), by: "cheque" });
    expect(await status(h, id)).toMatchObject({ status: "payee", paidBy: "cheque", invoice: { ref: "F12", cents: 8_000 } });
    for (const s of ["facture", "confirmee", "envoyee", "a_envoyer"]) {
      await h.me.mutation(api.orders.back, { id });
      expect((await status(h, id)).status).toBe(s);
    }
    await expect(h.me.mutation(api.orders.back, { id })).rejects.toThrow(/première étape/);
  });
  it("le montant facturé remplace le commandé dans la marge réelle", async () => {
    const { _id: id, eventId } = await order(h, "DJ Exemple", "Anniversaire de Mariam");
    const real = () => h.t.run(async (ctx) => bilanOf({ event: (await ctx.db.get(eventId!))!, quote: null, orders: await ctx.db.query("orders").withIndex("by_event", (q) => q.eq("eventId", eventId)).collect(), expenses: [] }, new Map()).realMarginCents);
    const before = await real();
    await h.me.mutation(api.orders.invoice, { id, cents: 30_000 });
    expect(await real()).toBe(before - 2_000);
  });
  it("une commande déjà envoyée puis modifiée doit être renvoyée", async () => {
    const o = await order(h, "Traiteur Exemple", "Baptême de Liam");
    await h.me.mutation(api.orders.update, { id: o._id, vendorId: o.vendorId, eventId: o.eventId, neededOn: o.neededOn, lines: [{ ...o.lines[0], qty: 46 }] });
    expect(await status(h, o._id)).toMatchObject({ status: "a_envoyer", changed: true, totalCents: 46 * 1_900 });
    expect((await h.me.query(api.orders.draft, { id: o._id }))!.body).toContain("remplace la précédente");
    await send(o._id);
    expect((await status(h, o._id)).changed).toBeUndefined();
  });
  it("annulée après l'envoi, elle demande à prévenir le prestataire ; rétablie, elle repart du bon pied", async () => {
    const o = await order(h, "Traiteur Exemple", "Baptême de Liam");
    await h.me.mutation(api.orders.cancel, { id: o._id });
    expect(await status(h, o._id)).toMatchObject({ status: "annulee", changed: true });
    await h.me.mutation(api.orders.back, { id: o._id });
    expect((await status(h, o._id)).status).toBe("confirmee");
    await h.me.mutation(api.orders.cancel, { id: o._id });
    expect((await h.me.query(api.orders.draft, { id: o._id }))!.subject).toContain("Annulation");
    await send(o._id);
    await h.me.mutation(api.orders.back, { id: o._id });
    expect((await status(h, o._id)).status).toBe("a_envoyer");
  });
  it("un prestataire retiré par une modification, ou par l'annulation de l'événement, reste à prévenir", async () => {
    const { eventId, _id } = await order(h, "Traiteur Exemple", "Henné de Salma");
    await h.t.run(async (ctx) => {
      const a = (await ctx.db.query("amendments").withIndex("by_event", (q) => q.eq("eventId", eventId!)).first())!;
      const lines = a.before.lines.filter((l) => l.name !== "Traiteur");
      const totalCents = lines.reduce((s, l) => s + l.qty * l.priceCents, 0);
      await ctx.db.patch(a._id, { after: { ...a.before, lines, totalCents }, diffCents: totalCents - a.before.totalCents });
      await acceptAmendment(ctx as never, a._id, { name: "Salma", way: "papier" }, { by: "equipe" });
    });
    expect(await status(h, _id)).toMatchObject({ status: "annulee", changed: true });
    const other = await order(h, "Traiteur Exemple", "Baptême de Liam");
    await h.t.run((ctx) => cancelEvent(ctx as never, other.eventId!, undefined, { by: "equipe" }));
    expect(await status(h, other._id)).toMatchObject({ status: "annulee", changed: true });
    await expect(h.me.mutation(api.orders.back, { id: other._id })).rejects.toThrow(/événement est annulé/);
  });
  it("ne part pas par e-mail sans messagerie, et rien ne change", async () => {
    const o = await order(h, "Ménage Exemple", "Baptême de Liam");
    await expect(h.me.mutation(api.orders.send, { id: o._id, by: "email", to: "menage@example.com", subject: "x", body: "y" })).rejects.toThrow(/messagerie/);
    expect((await status(h, o._id)).status).toBe("a_envoyer");
  });
  it("propose l'échéance des conditions du prestataire", () => {
    expect(suggestedDue("30 jours", undefined, "2027-01-02")).toBe("2027-02-01");
    expect(suggestedDue("Le soir même", "2027-01-16", "2027-01-02")).toBe("2027-01-16");
    expect(suggestedDue(undefined, undefined, "2027-01-02")).toBe("2027-01-02");
  });
  it("une adresse inconnue dans l'adresse de la page ne casse rien", async () => {
    expect(await h.me.query(api.orders.get, { id: "abc" })).toBeNull();
    expect(await h.me.query(api.vendors.get, { id: "abc" })).toBeNull();
  });
});

describe("prestataires", () => {
  it("signale une assurance expirée, bientôt expirée, ou un document manquant", () => {
    const doc = (kind: string, expiresOn?: string) => ({ kind, expiresOn }) as never;
    const rest = [doc("kbis"), doc("contrat")];
    expect(paperwork([doc("assurance", "2027-01-01"), ...rest], "2027-01-02").label).toBe("Assurance expirée");
    expect(paperwork([doc("assurance", "2027-01-20"), ...rest], "2027-01-02").label).toBe("Assurance à renouveler");
    expect(paperwork([doc("assurance", "2027-01-01"), doc("assurance", "2028-01-01"), ...rest], "2027-01-02").label).toBe("À jour");
    expect(paperwork(rest, "2027-01-02").label).toBe("À compléter");
  });
});

describe("matériel", () => {
  it("loue exactement ce qui manque, une seule fois", async () => {
    const h = await hub();
    const [lack] = (await h.me.query(api.stock.list, {})).shortages;
    expect(lack).toMatchObject({ name: "Mange-debout", missing: 2 });
    const args = { id: lack.stockItemId as Id<"stockItems">, date: lack.date };
    const { value, undoId } = await h.me.mutation(api.stock.rent, args);
    expect(await status(h, value)).toMatchObject({ status: "a_envoyer", rental: { qty: 2 }, totalCents: 720 });
    expect((await h.me.query(api.stock.list, {})).shortages).toEqual([]);
    await expect(h.me.mutation(api.stock.rent, args)).rejects.toThrow(/ne manque plus rien/);
    await h.me.mutation(api.undo.run, { undoId: undoId! });
    expect((await h.me.query(api.stock.list, {})).shortages).toHaveLength(1);
  });
  it("abîmé, réparé, jeté : les quantités restent justes", async () => {
    const h = await hub();
    const find = async () => (await h.me.query(api.stock.list, {})).items.find((i) => i.name === "Chaise Napoléon")!;
    const { _id: id } = await find();
    await h.me.mutation(api.stock.condition, { id, move: "abime", qty: 3 });
    expect(await find()).toMatchObject({ owned: 60, broken: 5, available: 55 });
    await h.me.mutation(api.stock.condition, { id, move: "repare", qty: 1 });
    await h.me.mutation(api.stock.condition, { id, move: "rebut", qty: 4 });
    expect(await find()).toMatchObject({ owned: 56, broken: 0, available: 56 });
    await expect(h.me.mutation(api.stock.condition, { id, move: "repare", qty: 1 })).rejects.toThrow();
    await expect(h.me.mutation(api.stock.archive, { id, archived: true })).rejects.toThrow(/catalogue/);
  });
});
