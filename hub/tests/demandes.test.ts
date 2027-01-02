import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { clientForRequest } from "../convex/clients";
import { parseFrenchDay, parseGuests, phoneKey, prettyPhone } from "../shared/contact";
import { addDays, today, weekday } from "../shared/dates";
import { hub, type T } from "./support";

const byName = (t: T, name: string) => t.run(async (ctx) => (await ctx.db.query("requests").collect()).find((r) => r.name === name || r.company === name)!);
const messages = (t: T, requestId: Id<"requests">) => t.run((ctx) => ctx.db.query("requestMessages").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect());
const clients = (t: T) => t.run((ctx) => ctx.db.query("clients").collect());
const person = { name: "Zoé Essai", eventType: "Baptême", source: "telephone" as const };

describe("lecture des coordonnées", () => {
  it("reconnaît un même numéro sous toutes ses formes", () => {
    for (const p of ["06 39 98 12 34", "+33 (0)6 39 98 12 34", "0033639981234", "06.39.98.12.34", "33639981234"]) expect(phoneKey(p)).toBe("33639981234");
    expect(phoneKey("12 34")).toBe("");
    expect(prettyPhone("+33639981234")).toBe("06 39 98 12 34");
    expect(prettyPhone("+32 470 12 34 56")).toBe("+32 470 12 34 56");
  });
  it("ne retient une date que si elle est exacte", () => {
    const now = "2027-03-10";
    expect(parseFrenchDay("Samedi 12 juin 2027", now)).toBe("2027-06-12");
    expect(parseFrenchDay("12/06/2027", now)).toBe("2027-06-12");
    expect(parseFrenchDay("1er août", now)).toBe("2027-08-01");
    expect(parseFrenchDay("5 février", now)).toBe("2028-02-05");
    for (const vague of ["juin 2027", "entre le 12 et le 20 juin", "31 février 2028", "12 juin 2020", "bientôt", ""]) expect(parseFrenchDay(vague, now), vague).toBeUndefined();
  });
  it("lit le nombre d'invités le plus grand", () => {
    expect(parseGuests("40 à 50 personnes")).toBe(50);
    expect(parseGuests("une trentaine")).toBeUndefined();
  });
});

describe("le client d'une demande", () => {
  it("crée la fiche une seule fois et la relie", async () => {
    const { t, me } = await hub();
    const r = await byName(t, "Nadia B.");
    const before = (await clients(t)).length;
    const first = await t.run((ctx) => clientForRequest(ctx, r._id));
    const { value: second } = await me.mutation(api.requests.toClient, { id: r._id });
    expect(second).toBe(first);
    expect(await clients(t)).toHaveLength(before + 1);
    expect((await byName(t, "Nadia B.")).clientId).toBe(first);
  });
  it("retrouve la fiche par e-mail ou par téléphone, la complète et la sort des archives", async () => {
    const { t, me } = await hub(false);
    const { value: byMail } = await me.mutation(api.clients.create, { name: "Zoé", kind: "particulier", email: "Zoe@Example.com" });
    const { value: byPhone } = await me.mutation(api.clients.create, { name: "Karim", kind: "particulier", phone: "0639980011" });
    await me.mutation(api.clients.setArchived, { id: byMail, archived: true });
    const { value: a } = await me.mutation(api.requests.create, { ...person, email: "zoe@example.com", phone: "06 39 98 77 88" });
    const { value: b } = await me.mutation(api.requests.create, { ...person, name: "K.", phone: "+33 6 39 98 00 11" });
    expect((await me.mutation(api.requests.toClient, { id: a })).value).toBe(byMail);
    expect((await me.mutation(api.requests.toClient, { id: b })).value).toBe(byPhone);
    const zoe = (await clients(t)).find((c) => c._id === byMail)!;
    expect(zoe).toMatchObject({ name: "Zoé", phone: "06 39 98 77 88" });
    expect(zoe.archivedAt).toBeUndefined();
  });
  it("signale un doublon, et accepte si on insiste", async () => {
    const { me } = await hub();
    const draft = { name: "Autre Léa", kind: "particulier" as const, email: "LEA@example.com" };
    expect(await me.query(api.clients.similar, { name: draft.name, email: draft.email })).toMatchObject({ name: "Léa", why: "email" });
    await expect(me.mutation(api.clients.create, draft)).rejects.toThrow();
    await me.mutation(api.clients.create, { ...draft, anyway: true });
  });
  it("refuse d'archiver un client dont l'événement est à venir", async () => {
    const { t, me } = await hub();
    const salma = (await clients(t)).find((c) => c.name === "Salma")!;
    await expect(me.mutation(api.clients.setArchived, { id: salma._id, archived: true })).rejects.toThrow();
  });
  it("un lien abîmé ne casse rien", async () => {
    const { me } = await hub();
    expect(await me.query(api.clients.get, { id: "n'importe quoi" })).toBeNull();
    expect(await me.query(api.requests.get, { id: "" })).toBeNull();
  });
});

describe("répondre", () => {
  it("met l'e-mail en attente, avance l'état, et « Annuler » défait tout", async () => {
    const { t, me } = await hub();
    const r = await byName(t, "Nadia B.");
    const before = (await messages(t, r._id)).length;
    const { undoId } = await me.mutation(api.requests.reply, { id: r._id, body: "Bonjour Nadia", way: "email" });
    const mail = await t.run(async (ctx) => (await ctx.db.query("emails").collect()).find((e) => e.requestId === r._id));
    expect(mail).toMatchObject({ to: "nadia@example.com", body: "Bonjour Nadia" });
    expect((await byName(t, "Nadia B.")).status).toBe("repondu");
    await me.mutation(api.undo.run, { undoId: undoId! });
    expect(await messages(t, r._id)).toHaveLength(before);
    expect((await byName(t, "Nadia B.")).status).toBe("nouveau");
    expect(await t.run(async (ctx) => (await ctx.db.query("emails").collect()).some((e) => e.requestId === r._id))).toBe(false);
  });
  it("une réponse faite ailleurs est notée sans e-mail", async () => {
    const { t, me } = await hub(false);
    const { value: id } = await me.mutation(api.requests.create, { ...person, phone: "06 39 98 77 88" });
    await expect(me.mutation(api.requests.reply, { id, body: "Bonjour", way: "email" })).rejects.toThrow("e-mail");
    await expect(me.mutation(api.requests.reply, { id, body: "  ", way: "telephone" })).rejects.toThrow("Écrivez");
    await me.mutation(api.requests.reply, { id, body: "Rappel fait", way: "telephone" });
    expect((await messages(t, id)).at(-1)).toMatchObject({ from: "agence", channel: "telephone", body: "Rappel fait" });
    expect(await t.run((ctx) => ctx.db.query("emails").collect())).toHaveLength(0);
  });
  it("une demande exige un moyen de répondre", async () => {
    const { me } = await hub(false);
    await expect(me.mutation(api.requests.create, person)).rejects.toThrow("téléphone ou une adresse e-mail");
    await expect(me.mutation(api.requests.create, { ...person, phone: "12" })).rejects.toThrow("pas complet");
  });
});

describe("visites et classement", () => {
  it("propose des créneaux libres, jamais le dimanche, et signale un conflit", async () => {
    const { me } = await hub();
    const slots = await me.query(api.requests.visitSlots, {});
    expect(slots).toHaveLength(4);
    for (const s of slots) {
      expect(weekday(s.date)).not.toBe(0);
      const day = (await me.query(api.requests.visitCheck, { date: s.date, startTime: s.startTime, endTime: "18:00" }))!;
      expect(day.confirmed).toHaveLength(0);
    }
  });
  it("une visite proposée est en option, convenue elle est confirmée, annulée elle rend l'état d'avant", async () => {
    const { t, me } = await hub();
    const r = await byName(t, "Nadia B.");
    const slot = { id: r._id, date: addDays(today(), 3), startTime: "10:00", endTime: "10:45" };
    const { value: eventId } = await me.mutation(api.requests.proposeVisit, { ...slot, body: "Venez", way: "email" });
    const status = async (id: Id<"events">) => t.run(async (ctx) => (await ctx.db.get(id))!.status);
    expect(await status(eventId)).toBe("option");
    expect((await byName(t, "Nadia B.")).status).toBe("visite");
    expect((await me.query(api.requests.visitCheck, { date: slot.date, startTime: slot.startTime, endTime: slot.endTime }))!.visits).toHaveLength(1);
    await me.mutation(api.requests.setVisit, { eventId, status: "confirme" });
    expect(await status(eventId)).toBe("confirme");
    await me.mutation(api.requests.setVisit, { eventId, status: "annule" });
    expect((await byName(t, "Nadia B.")).status).toBe("repondu");
    const { value: agreed } = await me.mutation(api.requests.proposeVisit, slot);
    expect(await status(agreed)).toBe("confirme");
    await expect(me.mutation(api.requests.proposeVisit, { ...slot, date: addDays(today(), -1) })).rejects.toThrow("à venir");
  });
  it("classe avec un motif, puis rouvre à l'état mérité", async () => {
    const { t, me } = await hub();
    const r = await byName(t, "Nadia B.");
    await me.mutation(api.requests.reply, { id: r._id, body: "Bonjour", way: "telephone" });
    await expect(me.mutation(api.requests.close, { id: r._id, reason: " " })).rejects.toThrow("pourquoi");
    await me.mutation(api.requests.close, { id: r._id, reason: "Budget" });
    expect(await byName(t, "Nadia B.")).toMatchObject({ status: "perdu", closedReason: "Budget" });
    await me.mutation(api.requests.archive, { id: r._id });
    await me.mutation(api.requests.reopen, { id: r._id });
    const after = await byName(t, "Nadia B.");
    expect(after.status).toBe("repondu");
    expect(after.archivedAt).toBeUndefined();
    expect(after.closedReason).toBeUndefined();
  });
});

describe("arrivée depuis le site", () => {
  const SECRET = "secret-de-test-0123456789-abcdefghij";
  beforeEach(() => vi.stubEnv("HUB_INTAKE_SECRET", SECRET));
  afterEach(() => vi.unstubAllEnvs());
  const body = { externalId: "contact:abcdef123456", source: "entreprise", name: "Paul Essai", company: "Atelier Exemple", email: "Paul@Example.com", phone: "+33639980022", eventType: "Séminaire", eventDate: "mars 2027", guests: "30 à 50", message: "Bonjour", details: [{ label: "Budget prévisionnel", value: "2000 €" }] };
  const post = (t: T, b: unknown, secret = SECRET) => t.fetch("/site/demande", { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: typeof b === "string" ? b : JSON.stringify(b) });
  const all = (t: T) => t.run((ctx) => ctx.db.query("requests").collect());

  it("enregistre tout, une seule fois", async () => {
    const { t } = await hub(false);
    const r = await post(t, body);
    expect(r.status).toBe(201);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect((await post(t, body)).status).toBe(200);
    const rows = await all(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "nouveau", source: "entreprise", name: "Paul Essai", company: "Atelier Exemple", email: "paul@example.com", phone: "06 39 98 00 22", guests: 50 });
    expect(rows[0].eventDate).toBeUndefined();
    expect(rows[0].details).toEqual(expect.arrayContaining([{ label: "Date indiquée", value: "mars 2027" }, { label: "Nombre de personnes indiqué", value: "30 à 50" }, { label: "Budget prévisionnel", value: "2000 €" }]));
  });
  it("refuse sans le bon secret, et reste fermée si rien n'est configuré", async () => {
    const { t } = await hub(false);
    expect((await post(t, body, "autre")).status).toBe(401);
    expect((await t.fetch("/site/demande", { method: "POST", body: "{}" })).status).toBe(401);
    for (const weak of ["", "trop-court"]) {
      vi.stubEnv("HUB_INTAKE_SECRET", weak);
      expect((await post(t, body, weak)).status).toBe(503);
    }
    expect(await all(t)).toHaveLength(0);
  });
  it("refuse un contenu illisible, incomplet ou trop long, sans le répéter", async () => {
    const { t } = await hub(false);
    expect((await post(t, "{")).status).toBe(400);
    const bad = await post(t, { ...body, source: "pirate", message: "" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).not.toContain("pirate");
    expect((await post(t, { ...body, message: "a".repeat(100_000) })).status).toBe(413);
    expect(await all(t)).toHaveLength(0);
  });
  it("limite le nombre d'appels", async () => {
    const { t } = await hub(false);
    for (let i = 0; i < 200; i++) await post(t, { ...body, externalId: `contact:numero-${i}` });
    expect((await post(t, { ...body, externalId: "contact:de-trop" })).status).toBe(429);
    expect(await all(t)).toHaveLength(200);
  });
  it("regroupe une conversation WhatsApp, et la remet à traiter", async () => {
    const { t, me } = await hub(false);
    const wa = { source: "whatsapp", name: "+33639980011", phone: "+33639980011", conversation: "33639980011" };
    await post(t, { ...wa, externalId: "whatsapp:premier1", message: "Bonjour", reply: "Bonjour, comment puis-je aider ?" });
    const [r] = await all(t);
    expect(r.name).toBe("06 39 98 00 11");
    await me.mutation(api.requests.reply, { id: r._id, body: "Je vous rappelle", way: "whatsapp" });
    await post(t, { ...wa, externalId: "whatsapp:second22", message: "Merci" });
    expect(await all(t)).toHaveLength(1);
    expect((await all(t))[0].status).toBe("nouveau");
    expect((await messages(t, r._id)).map((m) => m.body)).toEqual(["Bonjour", "Bonjour, comment puis-je aider ?", "Je vous rappelle", "Merci"]);
  });
});
