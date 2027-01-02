import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { sniff, type SignedView } from "../convex/portal";
import { addDays, dayInParis } from "../shared/dates";
import { hub, type T } from "./support";

const today = dayInParis(Date.now());
const META = { ip: "203.0.113.7", userAgent: "Téléphone d'essai" };
/** Le client, tel que Convex le voit : sans connexion, avec l'adresse constatée par la plateforme. */
const visitor = (t: T) => (t as unknown as { withRequestMetadata(m: unknown): T }).withRequestMetadata(META);
const quoteNamed = (t: T, name: string): Promise<Doc<"quotes">> => t.run(async (ctx) => (await ctx.db.query("quotes").collect()).find((q) => q.eventName.includes(name))!);
const eventOf = (t: T, q: Doc<"quotes">): Promise<Doc<"events">> => t.run(async (ctx) => (await ctx.db.get((await ctx.db.get(q._id))!.eventId!))!);
const signed = async (t: T, token: string): Promise<SignedView> => {
  const v = await t.query(api.portal.view, { token });
  if (v.state !== "ok" || !("invoices" in v)) throw new Error("dossier signé attendu");
  return v;
};
const texts = (t: T): Promise<string[]> => t.run(async (ctx) => (await ctx.db.query("activity").collect()).filter((a) => a.by === "client").map((a) => a.text));
const mails = (t: T): Promise<Doc<"emails">[]> => t.run((ctx) => ctx.db.query("emails").collect());
const PDF = new Blob(["%PDF-1.4 attestation"], { type: "application/pdf" });
const store = (t: T, b: Blob) => t.run((ctx) => ctx.storage.store(b));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  Object.assign(process.env, { RESEND_API_KEY: "essai", EMAIL_FROM: "essai@example.invalid", APP_URL: "https://hub.example.invalid" });
});

describe("ce que le client reçoit", () => {
  it("ne contient ni coût, ni marge, ni prestataire, ni note, ni identifiant", async () => {
    const { t } = await hub();
    const quotes = await t.run((ctx) => ctx.db.query("quotes").collect());
    const secrets = await t.run(async (ctx) => {
      for (const e of await ctx.db.query("events").collect()) await ctx.db.patch(e._id, { notes: "NOTE-INTERNE" });
      const ids = (await Promise.all((["quotes", "events", "clients", "vendors", "catalogItems", "orders", "invoices", "files"] as const).map((n) => ctx.db.query(n).collect()))).flat().map((d) => d._id as string);
      return [...ids, ...(await ctx.db.query("vendors").collect()).map((v) => v.name), "NOTE-INTERNE", "Charges du lieu"];
    });
    for (const q of quotes) {
      const json = JSON.stringify(await t.query(api.portal.view, { token: q.token }));
      for (const s of secrets) expect(json.includes(s), `${q.eventName} : ${s}`).toBe(false);
      for (const key of ["vendorId", "itemId", "planned", "token", "userAgent", "\"ip\"", "views", "margin"]) expect(json.includes(key), key).toBe(false);
      for (const other of quotes) if (other.clientId !== q.clientId) expect(json.includes(other.number)).toBe(false);
    }
  });
  it("un lien inconnu, mal formé ou un brouillon ne montre rien", async () => {
    const { t, me } = await hub();
    const q = await quoteNamed(t, "Inès");
    for (const token of ["", "x", "a".repeat(43), q._id]) expect(await t.query(api.portal.view, { token })).toMatchObject({ state: "inconnu" });
    await t.run((ctx) => ctx.db.patch(q._id, { status: "brouillon" }));
    expect(await t.query(api.portal.view, { token: q.token })).toMatchObject({ state: "preparation" });
    await expect(t.query(api.portal.preview, { token: q.token })).rejects.toThrow();
    expect(await me.query(api.portal.preview, { token: q.token })).toMatchObject({ state: "ok", quote: { number: q.number } });
    await expect(t.mutation(api.portal.sign, { token: q.token, hash: "", name: "Inès", agreed: true })).rejects.toThrow("plus valable");
  });
  it("compte une lecture, pas les rechargements ni Aïssa", async () => {
    const { t, me } = await hub();
    const q = await quoteNamed(t, "Inès");
    const count = () => t.run(async (ctx) => (await ctx.db.get(q._id))!.views.length);
    const start = await count();
    await me.mutation(api.portal.opened, { token: q.token });
    expect(await count()).toBe(start);
    for (let i = 0; i < 3; i++) await t.mutation(api.portal.opened, { token: q.token });
    expect(await count()).toBe(start + 1);
    await t.run(async (ctx) => ctx.db.patch(q._id, { views: [Date.now() - 31 * 60_000] }));
    await t.mutation(api.portal.opened, { token: q.token });
    expect(await count()).toBe(2);
  });
});

describe("signer le devis", () => {
  it("garde la preuve, confirme l'événement et prévient les deux", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Inès");
    const v = await t.query(api.portal.view, { token: q.token });
    if (v.state !== "ok") throw new Error();
    await visitor(t).mutation(api.portal.sign, { token: q.token, hash: v.quote.hash, name: "  Inès   Exemple ", agreed: true });
    const after = (await t.run((ctx) => ctx.db.get(q._id)))!;
    expect(after.signature).toMatchObject({ name: "Inès Exemple", way: "en_ligne", hash: v.quote.hash, ...META });
    expect(await eventOf(t, q)).toMatchObject({ status: "confirme" });
    const sent = await mails(t);
    expect(sent.map((m) => m.to).sort()).toEqual(["contact@example.com", "inesetyanis@example.com"]);
    expect((await texts(t)).some((x) => x.includes("signé par Inès Exemple"))).toBe(true);
    expect((await signed(t, q.token)).invoices.find((i) => i.kind === "acompte")).toMatchObject({ status: "emise", owedCents: Math.round(q.totalCents / 2) });
    await expect(t.mutation(api.portal.sign, { token: q.token, hash: v.quote.hash, name: "Inès", agreed: true })).rejects.toThrow("déjà signé");
  });
  it("refuse sans accord, sans nom, modifié, expiré, annulé ou date prise", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Inès");
    const v = await t.query(api.portal.view, { token: q.token });
    if (v.state !== "ok") throw new Error();
    const go = (x: object = {}) => t.mutation(api.portal.sign, { token: q.token, hash: v.quote.hash, name: "Inès", agreed: true, ...x });
    await expect(go({ agreed: false })).rejects.toThrow("Cochez la case");
    await expect(go({ name: " . " })).rejects.toThrow("prénom");
    await t.run((ctx) => ctx.db.patch(q._id, { discountCents: q.discountCents + 100, totalCents: q.totalCents - 100 }));
    await expect(go()).rejects.toThrow("changé pendant votre lecture");
    await t.run((ctx) => ctx.db.patch(q._id, { discountCents: q.discountCents, totalCents: q.totalCents }));
    const rival = await t.run(async (ctx) => {
      const { _id, _creationTime, ...e } = (await ctx.db.get(q.eventId!))!;
      void _id;
      void _creationTime;
      return ctx.db.insert("events", { ...e, status: "confirme" });
    });
    expect(await t.query(api.portal.view, { token: q.token })).toMatchObject({ taken: true });
    await expect(go()).rejects.toThrow("vient d'être réservée");
    await t.run((ctx) => ctx.db.delete(rival));
    await t.run((ctx) => ctx.db.patch(q._id, { validUntil: addDays(today, -1) }));
    const old = await t.query(api.portal.view, { token: q.token });
    await expect(go({ hash: old.state === "ok" ? old.quote.hash : "" })).rejects.toThrow("plus valable");
    await t.run((ctx) => ctx.db.patch(q._id, { status: "annule" }));
    await expect(go()).rejects.toThrow("ne peut plus être signé");
    expect((await t.run((ctx) => ctx.db.get(q._id)))!.signature).toBeUndefined();
  });
  it("un refus libère la date et donne le motif à Aïssa", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Inès");
    await t.mutation(api.portal.refuse, { token: q.token, reason: "Trop loin pour nos invités" });
    expect(await t.run((ctx) => ctx.db.get(q._id))).toMatchObject({ status: "refuse", refusedReason: "Trop loin pour nos invités" });
    expect(await eventOf(t, q)).toMatchObject({ status: "annule" });
    expect((await mails(t))[0]).toMatchObject({ to: "contact@example.com", body: expect.stringContaining("Trop loin") });
    await expect(t.mutation(api.portal.refuse, { token: q.token })).rejects.toThrow("n'attend plus");
  });
  it("une question arrive dans la demande, et les envois répétés s'arrêtent", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Inès");
    const requestId = await t.run(async (ctx) => {
      const r = (await ctx.db.query("requests").first())!;
      await ctx.db.patch(q._id, { requestId: r._id });
      return r._id;
    });
    await t.mutation(api.portal.ask, { token: q.token, text: "Peut-on venir la veille ?" });
    const messages = await t.run((ctx) => ctx.db.query("requestMessages").withIndex("by_request", (x) => x.eq("requestId", requestId)).collect());
    expect(messages.at(-1)).toMatchObject({ from: "client", body: "Peut-on venir la veille ?" });
    expect((await mails(t)).at(-1)?.body).toContain("Peut-on venir la veille ?");
    await expect(t.mutation(api.portal.ask, { token: q.token, text: " " })).rejects.toThrow("Écrivez votre question");
    for (let i = 0; i < 5; i++) await t.mutation(api.portal.ask, { token: q.token, text: "x".repeat(9000) });
    expect((await t.run((ctx) => ctx.db.query("requestMessages").withIndex("by_request", (x) => x.eq("requestId", requestId)).collect())).at(-1)?.body).toHaveLength(1500);
    await expect(t.mutation(api.portal.ask, { token: q.token, text: "Encore" })).rejects.toThrow("Trop d'essais");
  });
});

describe("après la signature", () => {
  it("accepter la modification met à jour le solde ; une version périmée est refusée", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Salma");
    const v = await signed(t, q.token);
    const planned = v.invoices.find((i) => i.kind === "solde")!.amountCents;
    expect(v.amendment).toMatchObject({ diffCents: 40_000, newBalanceCents: planned + 40_000, stale: false, taken: false });
    await expect(t.mutation(api.portal.accept, { token: q.token, hash: "autre", name: "Salma" })).rejects.toThrow("changé pendant votre lecture");
    await visitor(t).mutation(api.portal.accept, { token: q.token, hash: v.amendment!.hash, name: "Salma" });
    const w = await signed(t, q.token);
    expect(w.amendment).toBeNull();
    expect(w.accepted[0].signature?.hash).toBe(v.amendment!.hash);
    expect(w.event.totalCents).toBe(v.amendment!.afterCents);
    expect(w.invoices.find((i) => i.kind === "solde")!.amountCents).toBe(planned + 40_000);
    expect((await mails(t)).map((m) => m.to).sort()).toEqual(["contact@example.com", "salma@example.com"]);
  });
  it("refuser la modification laisse le devis signé intact", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Salma");
    const v = await signed(t, q.token);
    await t.mutation(api.portal.decline, { token: q.token, hash: v.amendment!.hash, reason: "Pas de DJ finalement" });
    const w = await signed(t, q.token);
    expect(w.amendment).toBeNull();
    expect(w.event.totalCents).toBe(v.event.totalCents);
    expect(await t.run((ctx) => ctx.db.query("amendments").first())).toMatchObject({ status: "refuse", refusedReason: "Pas de DJ finalement" });
    expect((await mails(t)).at(-1)?.subject).toContain("refuse la modification");
  });
  it("le même nombre d'invités confirme et coche l'étape ; un autre attend une modification", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Afterwork");
    const task = async () => (await t.run(async (ctx) => (await ctx.db.query("tasks").withIndex("by_event", (x) => x.eq("eventId", q.eventId!)).collect()).find((x) => x.key === "invites")))!.doneAt !== undefined;
    await t.mutation(api.portal.guests, { token: q.token, guests: 45 });
    expect(await task()).toBe(true);
    expect((await signed(t, q.token)).event.choices).toEqual({ guestsConfirmed: true });
    await t.mutation(api.portal.guests, { token: q.token, guests: 48 });
    expect(await task()).toBe(false);
    expect(await eventOf(t, q)).toMatchObject({ guests: 45, choices: { guests: 48 } });
    expect((await mails(t)).at(-1)?.subject).toBe("Studio Exemple annonce 48 invités au lieu de 45");
    const n = (await mails(t)).length;
    await t.mutation(api.portal.guests, { token: q.token, guests: 48 });
    expect((await mails(t)).length).toBe(n);
    await expect(t.mutation(api.portal.guests, { token: q.token, guests: 51 })).rejects.toThrow("50 personnes au maximum");
    for (const bad of [0, 1.5, -3, NaN]) await expect(t.mutation(api.portal.guests, { token: q.token, guests: bad })).rejects.toThrow("Indiquez");
    await expect(t.mutation(api.portal.guests, { token: (await quoteNamed(t, "Salma")).token, guests: 40 })).rejects.toThrow("Répondez d'abord");
    await expect(t.mutation(api.portal.guests, { token: (await quoteNamed(t, "Idriss")).token, guests: 40 })).rejects.toThrow("passé ou annulé");
  });
  it("le style choisi est enregistré, hors liste refusé", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Liam");
    expect((await signed(t, q.token)).event.hasDecor).toBe(true);
    expect((await signed(t, (await quoteNamed(t, "Afterwork")).token)).event.hasDecor).toBe(false);
    await t.mutation(api.portal.style, { token: q.token, style: "Bohème", note: "Tons clairs" });
    expect(await eventOf(t, q)).toMatchObject({ choices: { style: "Bohème", note: "Tons clairs", guests: 46 } });
    await expect(t.mutation(api.portal.style, { token: q.token, style: "Baroque" })).rejects.toThrow("Choisissez");
  });
  it("les états des lieux se signent une fois, sur le texte lu", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Idriss");
    const exit = (await signed(t, q.token)).inventories.find((i) => i.phase === "sortie")!;
    expect(exit.rooms.at(-1)).toMatchObject({ state: "probleme", costCents: 4_500 });
    await expect(t.mutation(api.portal.signInventory, { token: q.token, phase: "sortie", hash: "autre", name: "Idriss" })).rejects.toThrow("changé pendant");
    await visitor(t).mutation(api.portal.signInventory, { token: q.token, phase: "sortie", hash: exit.hash, name: "Idriss" });
    const row = await t.run(async (ctx) => (await ctx.db.query("inventories").collect()).find((i) => i.phase === "sortie"));
    expect(row?.signature).toMatchObject({ name: "Idriss", hash: exit.hash, ...META });
    await expect(t.mutation(api.portal.signInventory, { token: q.token, phase: "sortie", hash: exit.hash, name: "Idriss" })).rejects.toThrow("déjà signé");
  });
});

describe("attestation d'assurance", () => {
  it("range un vrai PDF et prévient Aïssa", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Salma");
    expect(await t.mutation(api.portal.uploadUrl, { token: q.token })).toContain("http");
    await t.action(api.portal.depositInsurance, { token: q.token, storageId: await store(t, PDF), name: "attestation.pdf" });
    expect((await signed(t, q.token)).event.insurance).toEqual({ status: "deposee", fileName: "attestation.pdf" });
    expect((await mails(t)).at(-1)?.subject).toContain("a déposé son attestation");
  });
  it("refuse un lien sans valeur, un faux PDF et un fichier déjà rangé", async () => {
    const { t } = await hub();
    const q = await quoteNamed(t, "Salma");
    await expect(t.mutation(api.portal.uploadUrl, { token: "a".repeat(43) })).rejects.toThrow("plus valable");
    await expect(t.mutation(api.portal.uploadUrl, { token: (await quoteNamed(t, "Inès")).token })).rejects.toThrow("Signez d'abord");
    await expect(t.mutation(api.portal.uploadUrl, { token: (await quoteNamed(t, "Afterwork")).token })).rejects.toThrow("déjà vérifiée");
    const fake = await store(t, new Blob(["<script>alert(1)</script>"], { type: "application/pdf" }));
    await expect(t.action(api.portal.depositInsurance, { token: q.token, storageId: fake, name: "x.pdf" })).rejects.toThrow("ni une photo ni un PDF");
    expect(await t.run((ctx) => ctx.db.system.get(fake))).toBeNull();
    const mine = await store(t, PDF);
    await t.run((ctx) => ctx.db.insert("files", { storageId: mine, name: "facture", type: "application/pdf", size: 1, by: "equipe", at: 0 }));
    await expect(t.action(api.portal.depositInsurance, { token: q.token, storageId: mine, name: "x.pdf" })).rejects.toThrow("déjà enregistré");
    expect(await t.run((ctx) => ctx.db.system.get(mine))).not.toBeNull();
  });
  it("reconnaît les formats acceptés à leurs premiers octets", () => {
    const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(sniff(b("\xff\xd8\xff\xe0"))?.test("image/jpeg")).toBe(true);
    expect(sniff(b("\x89PNG\r\n\x1a\n"))?.test("image/png")).toBe(true);
    expect(sniff(b("RIFF0000WEBP"))?.test("image/webp")).toBe(true);
    expect(sniff(b("0000ftypheic"))?.test("image/heic")).toBe(true);
    expect(sniff(b("<svg>"))).toBeNull();
  });
});
