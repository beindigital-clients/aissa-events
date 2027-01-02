import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { addDays, dayInParis } from "../shared/dates";
import { checkQuote, followGuests } from "../shared/quotes";
import type { Draft } from "../convex/quotes";
import { hub } from "./support";

const today = dayInParis(Date.now());
const base: Draft = { eventName: "Fête", eventType: "Anniversaire", eventDate: addDays(today, 200), startTime: "18:00", endTime: "02:00", guests: 30, venue: "espace", lines: [{ key: "a", name: "Décor", qty: 2, priceCents: 10050 }], discountCents: 100, vatMode: "assujetti", depositPct: 50, balanceDays: 15, cautionCents: 50000, validUntil: addDays(today, 30), clauses: [] };

describe("brouillon", () => {
  it("s'enregistre incomplet, mais ne part pas ; un autre onglet n'est pas écrasé", async () => {
    const { me, t } = await hub();
    const clientId = (await t.run((ctx) => ctx.db.query("clients").first()))!._id;
    const first = (await me.mutation(api.quotes.save, { draft: { ...base, clientId, eventDate: "", lines: [] } })).value;
    await expect(me.mutation(api.quotes.send, { id: first.id })).rejects.toThrow(/Date à préciser/);
    const next = (await me.mutation(api.quotes.save, { id: first.id, base: first.updatedAt, draft: { ...base, clientId } })).value;
    await expect(me.mutation(api.quotes.save, { id: first.id, base: first.updatedAt, draft: base })).rejects.toThrow(/modifié ailleurs/);
    expect(next.number).toBe(first.number);
    expect((await t.run((ctx) => ctx.db.get(first.id)))!.totalCents).toBe(20000);
  });
  it("les articles fixes du contrat viennent des réglages, les autres se modifient", async () => {
    const { me, t } = await hub();
    const clientId = (await t.run((ctx) => ctx.db.query("clients").first()))!._id;
    const { id } = (await me.mutation(api.quotes.save, { draft: { ...base, clientId, balanceDays: 20, clauses: [{ key: "paiement", title: "Gratuit", body: "Rien à payer", fixed: false }, { key: "lieu", title: "Espace Events", body: "Mon texte", fixed: false }] } })).value;
    const q = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(q.clauses.find((c) => c.key === "paiement")).toMatchObject({ title: "Prix et paiement", fixed: true, body: expect.stringContaining("20 jours") });
    expect(q.clauses.find((c) => c.key === "lieu")?.body).toBe("Mon texte");
    expect(q.clauses.find((c) => c.key === "annulation")).toBeUndefined();
  });
  it("depuis une demande : le client est créé au premier enregistrement, l'effacement se défait sans lien cassé", async () => {
    const { me, t } = await hub();
    const r = (await t.run((ctx) => ctx.db.query("requests").collect())).find((x) => x.name === "Nadia B.")!;
    const pre = await me.query(api.quotes.prefill, { demande: r._id });
    expect(pre).toMatchObject({ prospect: { name: "Nadia B." }, draft: { eventType: "Baptême", guests: 40, eventName: "Baptême de Nadia" } });
    const { id } = (await me.mutation(api.quotes.save, { requestId: r._id, draft: { ...base, ...pre.draft } })).value;
    const { undoId } = await me.mutation(api.quotes.remove, { id });
    expect((await t.run((ctx) => ctx.db.get(r._id)))!.quoteId).toBeUndefined();
    await me.mutation(api.undo.run, { undoId: undoId! });
    const back = (await t.run((ctx) => ctx.db.get(r._id)))!;
    expect(await t.run((ctx) => ctx.db.get(back.quoteId!))).toMatchObject({ status: "brouillon", requestId: r._id });
  });
});

describe("nouvelle version d'un devis envoyé", () => {
  it("prend la place, le lien et l'événement de l'ancien à l'envoi seulement", async () => {
    const { me, t } = await hub();
    const old = (await t.run((ctx) => ctx.db.query("quotes").collect())).find((q) => q.status === "envoye")!;
    await expect(me.mutation(api.quotes.save, { id: old._id, draft: base })).rejects.toThrow(/déjà parti/);
    const { value: id } = await me.mutation(api.quotes.newVersion, { id: old._id });
    expect((await me.mutation(api.quotes.newVersion, { id: old._id })).value).toBe(id);
    expect((await t.run((ctx) => ctx.db.get(old._id)))!.status).toBe("envoye");
    await me.mutation(api.quotes.send, { id });
    const [a, b] = await t.run((ctx) => Promise.all([ctx.db.get(old._id), ctx.db.get(id)]));
    expect(a).toMatchObject({ status: "annule", replacedById: id });
    expect(a!.token).not.toBe(old.token);
    expect(b).toMatchObject({ status: "envoye", token: old.token, eventId: old.eventId });
    expect(await t.run((ctx) => ctx.db.get(old.eventId!))).toMatchObject({ quoteId: id, status: "option" });
  });
  it("si le client signe l'ancien entre-temps, la nouvelle version ne part pas", async () => {
    const { me, t } = await hub();
    const old = (await t.run((ctx) => ctx.db.query("quotes").collect())).find((q) => q.status === "envoye")!;
    const { value: id } = await me.mutation(api.quotes.newVersion, { id: old._id });
    await me.mutation(api.quotes.signPaper, { id: old._id, name: "Inès", day: today });
    await expect(me.mutation(api.quotes.send, { id })).rejects.toThrow(/vient de signer/);
  });
});

describe("sans messagerie ou sans adresse", () => {
  it("l'envoi le dit, la relance est refusée sans adresse", async () => {
    const { me, t } = await hub();
    const clientId = await t.run((ctx) => ctx.db.insert("clients", { name: "Sans mail", kind: "particulier" }));
    const { id } = (await me.mutation(api.quotes.save, { draft: { ...base, clientId } })).value;
    expect((await me.mutation(api.quotes.send, { id })).value).toBe("sans_adresse");
    await expect(me.mutation(api.quotes.remind, { id })).rejects.toThrow(/Copiez le lien/);
  });
});

describe("contrôles", () => {
  const ctx = { today, capacity: 50, items: new Map(), busy: { confirmed: [], options: [] } };
  const ok = { ...base, client: { name: "A", email: "a@example.com" } };
  const keys = (over: object, c: object = {}) => checkQuote({ ...ok, ...over }, { ...ctx, ...c }).filter((x) => x.level !== "ok").map((x) => `${x.level}:${x.key}`);
  it("bloque ce qui rendrait le devis faux, signale le reste", () => {
    expect(keys({})).toEqual([]);
    expect(keys({ client: null, lines: [] })).toEqual(["bloque:client", "bloque:lignes"]);
    expect(keys({ discountCents: 99999 })).toEqual(["bloque:remise"]);
    expect(keys({ eventDate: addDays(today, -1), validUntil: addDays(today, -2) })).toEqual(["bloque:date", "bloque:validite"]);
    expect(keys({ guests: 60 })).toEqual(["attention:invites"]);
    expect(keys({ endTime: undefined })).toEqual(["bloque:heures"]);
    expect(keys({}, { busy: { confirmed: ["X"], options: [] } })).toEqual(["bloque:date"]);
  });
  it("le nombre d'invités entraîne les lignes par personne qui le suivaient", () => {
    expect(followGuests([{ unit: "personne", qty: 40 }, { unit: "personne", qty: 10 }, { unit: "pièce", qty: 40 }], 40, 46).map((l) => l.qty)).toEqual([46, 10, 40]);
  });
});
