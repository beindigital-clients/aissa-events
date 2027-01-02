/**
 * Les règles métier, de bout en bout : une demande devient un devis, une fête, puis un bilan. Après chaque étape, les mêmes vérités
 * doivent tenir partout : factures = total dû, numéros sans trou, un même chiffre sur tous les écrans, marge = ventes HT moins coûts.
 */
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id, TableNames } from "../convex/_generated/dataModel";
import type { Draft } from "../convex/quotes";
import type { SignedView } from "../convex/portal";
import { costsOf, freezeLines, linesTotal, lineTotal } from "../shared/catalog";
import { addDays, dayInParis } from "../shared/dates";
import { ROOMS } from "../shared/labels";
import { toHt } from "../shared/money";
import { hub } from "./support";

const MAIL = { RESEND_API_KEY: "essai", EMAIL_FROM: "essai@example.invalid", APP_URL: "https://hub.example.invalid" };
const at = (day: string, time = "10:00") => vi.setSystemTime(new Date(`${day}T${time}:00Z`));
const now = () => dayInParis(Date.now());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2027-03-01");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const k of Object.keys(MAIL)) delete process.env[k];
});

type Terms = Doc<"amendments">["after"];
async function start() {
  const h = await hub(false);
  const ids = await h.t.run(async (ctx) => {
    await ctx.db.patch(h.sid, { expiresAt: Date.now() + 5 * 365 * 86_400_000 });
    const traiteur = await ctx.db.insert("vendors", { name: "Traiteur", trade: "Traiteur" });
    const dj = await ctx.db.insert("vendors", { name: "DJ", trade: "Musique" });
    const chaises = await ctx.db.insert("stockItems", { name: "Chaise", category: "Mobilier", owned: 60, broken: 0 });
    const item = (name: string, priceCents: number, costCents: number, more: Partial<Doc<"catalogItems">> = {}) => ctx.db.insert("catalogItems", { name, category: "Autre", unit: "personne", priceCents, costCents, source: "maison", order: 1, ...more });
    const repas = await item("Repas", 3000, 1900, { source: "prestataire", vendorId: traiteur });
    const son = await item("DJ", 40000, 28000, { source: "prestataire", vendorId: dj });
    const chaise = await item("Chaise", 300, 40, { source: "stock", stockItemId: chaises });
    const charges = await item("Charges du lieu", 0, 9000, { internal: true });
    const pack = await item("Pack fête", 150000, 0, { unit: "forfait", components: [{ itemId: chaise, qty: 50 }, { itemId: son, qty: 1 }, { itemId: charges, qty: 1 }] });
    return { traiteur, dj, chaises, repas, son, chaise, charges, pack, client: await ctx.db.insert("clients", { name: "Mariam", kind: "particulier", email: "mariam@example.com" }) };
  });
  const line = (key: string, itemId: Id<"catalogItems">, name: string, qty: number, priceCents: number) => ({ key, itemId, name, unit: "personne", qty, priceCents });
  const draft = (over: Partial<Draft> = {}): Draft => ({
    clientId: ids.client, eventName: "Anniversaire de Mariam", eventType: "Anniversaire", eventDate: addDays(now(), 60), startTime: "18:00", endTime: "02:00", guests: 40, venue: "espace",
    lines: [line("a", ids.pack, "Pack fête", 1, 150000), line("b", ids.repas, "Repas", 40, 3000)], discountCents: 0, vatMode: "assujetti", depositPct: 50, balanceDays: 15, cautionCents: 50000, validUntil: addDays(now(), 30), clauses: [], ...over,
  });
  const create = async (over: Partial<Draft> = {}) => (await h.me.mutation(api.quotes.save, { draft: draft(over) })).value.id;
  const sent = async (over: Partial<Draft> = {}) => {
    const id = await create(over);
    await h.me.mutation(api.quotes.send, { id });
    return id;
  };
  const signed = async (over: Partial<Draft> = {}) => {
    const id = await sent(over);
    return { id, eventId: (await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() })).value };
  };
  const get = <T extends TableNames>(id: Id<T>) => h.t.run(async (ctx) => (await ctx.db.get(id)) as Doc<T>);
  const all = <T extends TableNames>(table: T) => h.t.run(async (ctx) => (await ctx.db.query(table).collect()) as Doc<T>[]);
  const portal = async (id: Id<"quotes">) => {
    const v = await h.t.query(api.portal.view, { token: (await get(id)).token });
    if (v.state !== "ok") throw new Error("espace client indisponible");
    return v;
  };
  const amend = async (quoteId: Id<"quotes">, change: (t: Terms) => Partial<Terms>, accept = true) => {
    const e = (await h.me.query(api.amendments.editor, { id: quoteId }))!;
    const { value: id } = await h.me.mutation(api.amendments.save, { quoteId, after: { ...e.current, ...change(e.current) } });
    await h.me.mutation(api.amendments.send, { id });
    return { id, undoId: accept ? (await h.me.mutation(api.amendments.signPaper, { id, name: "Mariam", day: now() })).undoId : null };
  };
  const undo = (undoId: Id<"undos"> | null) => h.me.mutation(api.undo.run, { undoId: undoId! });
  return { ...h, ids, line, draft, create, sent, signed, get, all, portal, amend, undo };
}
type Hub = Awaited<ReturnType<typeof start>>;
const live = (l: Doc<"invoices">[]) => l.filter((i) => i.status !== "annulee");
const sum = (l: readonly { amountCents: number }[]) => l.reduce((a, i) => a + i.amountCents, 0);

/** Ce qui doit rester vrai à tout moment. `credited` : avoirs accordés sans refaire la facture. */
async function check(h: Hub, quoteId: Id<"quotes">, credited = 0) {
  const [invoices, counters, quote] = await Promise.all([h.all("invoices"), h.all("counters"), h.get(quoteId)]);
  // numéros : chaque année va de 1 à n, sans trou ni doublon, et le compteur le sait
  const years = Map.groupBy(invoices.filter((i) => i.number), (i) => i.number!.slice(2, 6));
  for (const [year, list] of years) {
    expect(list.map((i) => Number(i.number!.slice(7))).sort((a, b) => a - b)).toEqual(list.map((_, n) => n + 1));
    expect(counters.find((c) => c.kind === "facture" && c.year === Number(year))?.value).toBe(list.length);
  }
  for (const i of invoices) {
    expect(Number.isInteger(i.amountCents)).toBe(true);
    if (i.status === "emise" || i.status === "payee") expect(i.number).toBeTruthy();
    expect(!!i.paidOn).toBe(i.status === "payee");
    if (i.status !== "annulee") expect(Math.sign(i.amountCents)).toBe(i.kind === "avoir" ? -1 : 1);
    // une facture n'est jamais corrigée au-delà de son montant
    if (i.kind !== "avoir" && i.status !== "annulee") expect(i.amountCents + sum(live(invoices).filter((x) => x.refInvoiceId === i._id))).toBeGreaterThanOrEqual(0);
  }
  if (quote.status !== "signe") return;
  const event = await h.get(quote.eventId!);
  const mine = live(invoices).filter((i) => i.eventId === event._id);
  if (event.status === "annule") return;
  expect(linesTotal(event.lines) - event.discountCents).toBe(event.totalCents);
  expect(sum(mine)).toBe(event.totalCents - credited);

  const [dossier, sheet, view, card, home, money, totals] = await Promise.all([
    h.me.query(api.dossier.get, { id: event._id }), h.me.query(api.quotes.get, { id: quoteId }), h.portal(quoteId), h.me.query(api.clients.get, { id: quote.clientId }), h.me.query(api.home.today, {}),
    h.me.query(api.finances.overview, { period: now().slice(0, 4) }), h.me.query(api.quotes.totals, {}),
  ]);
  const client = view as SignedView;
  for (const cents of [dossier!.event.totalCents, sheet!.event!.totalCents, client.event.totalCents, card!.totals.soldCents]) expect(cents).toBe(event.totalCents);
  expect(card!.totals.paidCents + card!.totals.dueCents).toBe(event.totalCents - credited);
  const due = sum(mine.filter((i) => i.status !== "payee"));
  for (const cents of [money.toReceiveCents, home.stats.finances!.toReceiveCents, totals.toCollect.cents, card!.totals.dueCents]) expect(cents).toBe(due);
  expect(home.stats.finances!.lateCents).toBe(totals.late.cents);
  expect(money.lateCents).toBe(totals.late.cents);
  // ce que le client voit à régler : ce qui est émis, avoirs déduits
  const owed = client.invoices.reduce((a, i) => a + i.owedCents, 0);
  const refunds = sum(mine.filter((i) => i.kind === "avoir" && i.status === "emise" && invoices.find((x) => x._id === i.refInvoiceId)?.status !== "emise"));
  expect(owed + refunds).toBe(sum(mine.filter((i) => i.status === "emise")));
  expect(JSON.stringify(view)).not.toMatch(/leaves|vendorId|stockItemId|frozen/);
  expect(JSON.stringify([client.quote.lines, client.event.lines, client.accepted, client.amendment])).not.toMatch(/cost/i);

  // la composition signée suffit : le catalogue n'est plus nécessaire
  const costs = costsOf(event.lines, new Map());
  expect(event.planned).toEqual({ internalCents: costs.internalCents, vendors: costs.vendors.map((x) => ({ vendorId: x.vendorId, cents: x.cents })) });
  const b = dossier!.bilan!;
  expect(b.salesHtCents).toBe(toHt(event.totalCents, { mode: quote.vatMode, rateBp: quote.vatRateBp }));
  expect(b.plannedMarginCents).toBe(b.salesHtCents - costs.totalCents);
  expect(b.realMarginCents).toBe(b.salesHtCents - b.rows.reduce((a, r) => a + r.realCents, 0));
  const row = (await h.me.query(api.finances.overview, { period: event.date.slice(0, 4) })).margins.find((m) => m._id === event._id)!;
  expect([row.salesHtCents, row.plannedMarginCents, row.realMarginCents, row.waiting]).toEqual([b.salesHtCents, b.plannedMarginCents, b.realMarginCents, b.waiting]);
}

describe("le parcours complet", () => {
  it("demande, devis, signature en ligne, acompte, hausse, baisse, solde, jour J, états des lieux, retenue, bilan", async () => {
    const h = await start();
    const { value: requestId } = await h.me.mutation(api.requests.create, { name: "Léa Martin", email: "lea@example.com", phone: "", eventType: "Mariage", eventDate: "2027-05-15", guests: 40, source: "telephone" });
    const { id } = (await h.me.mutation(api.quotes.save, { requestId, draft: { ...h.draft({ eventDate: "2027-05-15" }), clientId: undefined } })).value;
    await h.me.mutation(api.quotes.send, { id });
    await check(h, id);
    expect((await h.get(requestId)).status).toBe("devis");

    const seen = await h.portal(id);
    expect(seen.quote.lines[0].includes).toEqual([{ name: "Chaise", qty: 50 }, { name: "DJ", qty: 1 }]);
    await h.t.mutation(api.portal.sign, { token: (await h.get(id)).token, hash: seen.quote.hash, name: "Léa Martin", agreed: true });
    await check(h, id);
    const eventId = (await h.get(id)).eventId!;
    expect((await h.get(requestId)).status).toBe("gagne");
    const mine = async (kind: string) => live(await h.all("invoices")).find((i) => i.kind === kind)!;
    expect((await mine("acompte")).amountCents).toBe(135000);

    await h.me.mutation(api.invoices.pay, { id: (await mine("acompte"))._id, on: now(), by: "virement" });
    await check(h, id);
    await h.amend(id, (t) => ({ guests: 50, lines: t.lines.map((l) => (l.key === "b" ? { ...l, qty: 50 } : l)) }));
    await check(h, id);
    expect((await mine("solde")).amountCents).toBe(165000);
    await h.amend(id, (t) => ({ lines: t.lines.map((l) => (l.key === "b" ? { ...l, qty: 45 } : l)), discountCents: 5000 }));
    await check(h, id);
    expect((await mine("solde")).amountCents).toBe(145000);

    at("2027-04-16", "05:00");
    await h.t.mutation(internal.daily.run, {});
    await h.t.mutation(internal.daily.run, {});
    await check(h, id);
    expect(await mine("solde")).toMatchObject({ status: "emise", number: "F-2027-002", dueOn: "2027-04-30" });
    await h.me.mutation(api.invoices.pay, { id: (await mine("solde"))._id, on: now(), by: "carte" });
    await h.me.mutation(api.dossier.receiveCaution, { id: eventId, cents: 50000, method: "cheque", on: now() });
    for (const o of await h.all("orders")) {
      await h.me.mutation(api.orders.send, { id: o._id, by: "main", subject: "Commande", body: "Bonjour" });
      await h.me.mutation(api.orders.invoice, { id: o._id, ref: "X1", cents: o.totalCents + 1000 });
    }
    await check(h, id);

    // le soir même, puis passé minuit
    at("2027-05-15", "17:00");
    await h.me.mutation(api.inventories.restOk, { eventId, phase: "entree" });
    await h.me.mutation(api.inventories.sign, { eventId, phase: "entree", name: "Léa" });
    const dday = async () => (await h.me.query(api.home.today, {})).todos.filter((x) => x.icon === "jour").map((x) => x.detail);
    expect(await dday()).toEqual(["Aujourd'hui à 18 h 00"]);
    at("2027-05-15", "23:30");
    expect(now()).toBe("2027-05-16");
    expect(await dday()).toEqual(["Jusqu'à 2 h 00"]);
    at("2027-05-16", "05:00");
    await h.t.mutation(internal.daily.run, {});
    expect(await dday()).toEqual([]);
    expect((await h.get(eventId)).status).toBe("termine");

    await h.me.mutation(api.inventories.restOk, { eventId, phase: "sortie" });
    await h.me.mutation(api.inventories.setRoom, { eventId, phase: "sortie", key: ROOMS[0].key, state: "probleme", note: "Chaise cassée", costCents: 12000 });
    await h.me.mutation(api.inventories.sign, { eventId, phase: "sortie", name: "Léa" });
    await h.me.mutation(api.dossier.returnCaution, { id: eventId, keptCents: 12000, reason: "Chaise cassée", on: now() });
    await check(h, id);
    await h.me.mutation(api.dossier.closeReview, { id: eventId });
    await check(h, id);
    const b = (await h.me.query(api.dossier.get, { id: eventId }))!;
    expect(b.bilan).toMatchObject({ waiting: 0, realCents: b.bilan!.plannedCents + 2000 - 12000 });
    expect(b.actions).toEqual([]);
  });

  /** Mêmes graines, mêmes tirages : un échec se rejoue. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  it.each([1, 2, 3, 5, 8, 13, 21, 34, 55, 89])("tirage %i : 30 gestes au hasard gardent les comptes justes", async (seed) => {
    const h = await start();
    const r = random(seed);
    const int = (min: number, max: number) => min + Math.floor(r() * (max - min + 1));
    const { id, eventId } = await h.signed({ eventDate: addDays(now(), 120), depositPct: int(0, 100), discountCents: int(0, 9999), vatMode: r() < 0.3 ? "franchise" : "assujetti" });
    await check(h, id);
    let last: Id<"undos"> | null = null;
    const pick = async (f: (i: Doc<"invoices">) => boolean) => {
      const l = (await h.all("invoices")).filter(f);
      if (!l.length) throw new ConvexError("rien à choisir");
      return l[int(0, l.length - 1)]._id;
    };
    const change = (t: Terms): Partial<Terms> => {
      const lines = t.lines.map((l) => (r() < 0.5 ? { ...l, qty: int(1, 9000) / (r() < 0.3 ? 100 : 100 / 4), priceCents: int(1, 40000) } : l)).filter((_, n) => n === 0 || r() > 0.2);
      if (r() < 0.4) lines.push(h.line(`n${int(1, 1e9)}`, r() < 0.5 ? h.ids.son : h.ids.pack, "Ajout", int(1, 3), int(0, 90000)));
      return { lines, discountCents: Math.min(int(0, 20000), linesTotal(lines)), ...(r() < 0.3 ? { date: addDays(t.date, int(1, 5)) } : {}) };
    };
    const acts: (() => Promise<{ undoId?: Id<"undos"> | null } | void>)[] = [
      () => h.amend(id, change), () => h.amend(id, change), () => h.amend(id, change),
      async () => h.me.mutation(api.invoices.pay, { id: await pick((i) => i.status === "emise" || i.status === "prevue"), on: now(), by: "virement" }),
      async () => h.me.mutation(api.invoices.pay, { id: await pick((i) => i.status === "emise"), on: now(), by: "virement" }),
      async () => h.me.mutation(api.invoices.unpay, { id: await pick((i) => i.status === "payee") }),
      async () => {
        const i = await h.get(await pick((x) => x.kind !== "avoir" && (x.status === "emise" || x.status === "payee")));
        const left = i.amountCents + sum(live(await h.all("invoices")).filter((x) => x.refInvoiceId === i._id));
        return h.me.mutation(api.invoices.credit, { id: i._id, cents: left, redo: true });
      },
      async () => void (last && (await h.undo(last))),
      async () => void (await h.t.run(async (ctx) => {
        await ctx.db.patch(h.ids.pack, { components: [{ itemId: h.ids.chaise, qty: int(1, 90) }, ...(r() < 0.5 ? [{ itemId: h.ids.repas, qty: int(1, 5) }] : [])] });
        await ctx.db.patch(h.ids.son, { costCents: int(1, 50000) });
      })),
      async () => {
        at(addDays(now(), int(1, 9)), "05:00");
        await h.t.mutation(internal.daily.run, {});
      },
    ];
    let done = 0;
    for (let n = 0; n < 30; n++) {
      try {
        const out = await acts[int(0, acts.length - 1)]();
        last = (out && out.undoId) || null;
        done++;
      } catch (e) {
        // un refus expliqué est normal ; une panne ne l'est pas
        if (!(e instanceof ConvexError)) throw e;
      }
      await check(h, id);
    }
    expect(done).toBeGreaterThan(8);
    expect((await h.get(eventId)).status).not.toBe("annule");
  });
});

describe("ce que comprend une formule", () => {
  const recompose = (h: Hub) => h.t.run(async (ctx) => {
    await ctx.db.patch(h.ids.pack, { components: [{ itemId: h.ids.repas, qty: 3 }] });
    await ctx.db.patch(h.ids.chaise, { name: "Tabouret", costCents: 999 });
  });
  it("est fixé à l'envoi : ni le client, ni les coûts, ni le matériel ne suivent le catalogue", async () => {
    const h = await start();
    const id = await h.sent();
    const before = await h.portal(id);
    await recompose(h);
    expect((await h.portal(id)).quote).toEqual(before.quote);
    const { value: eventId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() });
    expect((await h.get(id)).signature!.hash).toBe(before.quote.hash);
    const d = (await h.me.query(api.dossier.get, { id: eventId }))!;
    expect(d.lines[0]).toMatchObject({ source: "Pack", parts: [{ name: "Chaise", qty: 50 }, { name: "DJ", qty: 1 }] });
    expect(d.material).toMatchObject([{ needed: 50 }]);
    const planned = d.event.planned;
    await h.t.run((ctx) => ctx.db.patch(h.ids.son, { costCents: 1 }));
    const later = (await h.me.query(api.dossier.get, { id: eventId }))!;
    expect(later.event.planned).toEqual(planned);
    expect(later.bilan).toEqual(d.bilan);
    await check(h, id);
  });
  it("entre dans l'empreinte signée", async () => {
    const h = await start();
    const a = await h.portal(await h.sent());
    await h.t.run((ctx) => ctx.db.patch(h.ids.pack, { components: [{ itemId: h.ids.chaise, qty: 49 }] }));
    const second = await h.sent();
    expect((await h.portal(second)).quote.hash).not.toBe(a.quote.hash);
  });
  it("une modification fixe les formules qu'elle ajoute et garde celles déjà signées", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    await recompose(h);
    await h.amend(id, (t) => ({ lines: [...t.lines, h.line("z", h.ids.pack, "Second pack", 1, 1000)] }), false);
    const v = (await h.portal(id)) as SignedView;
    expect(v.amendment!.rows[0].includes).toEqual([{ name: "Repas", qty: 3 }]);
    await h.t.run((ctx) => ctx.db.patch(h.ids.pack, { components: [] }));
    await h.t.mutation(api.portal.accept, { token: (await h.get(id)).token, hash: v.amendment!.hash, name: "Mariam" });
    const e = await h.get(eventId);
    expect(e.lines.map((l) => l.frozen!.includes.map((c) => c.name))).toEqual([["Chaise", "DJ"], [], ["Repas"]]);
    await check(h, id);
  });
  it("un devis parti sans ce contenu montre le catalogue, puis le fixe à la signature", async () => {
    const h = await start();
    const id = await h.sent();
    const bare = async (q: Id<"quotes">) => h.t.run(async (ctx) => {
      const lines = (await ctx.db.get(q))!.lines.map(({ frozen, ...l }) => (void frozen, l));
      await ctx.db.patch(q, { lines });
      for (const e of await ctx.db.query("events").collect()) await ctx.db.patch(e._id, { lines });
    });
    await bare(id);
    const old = await h.portal(id);
    expect(old.quote.lines[0].includes).toHaveLength(2);
    const { token } = await h.get(id);
    await recompose(h);
    await expect(h.t.mutation(api.portal.sign, { token, hash: old.quote.hash, name: "Mariam", agreed: true })).rejects.toThrow(/a changé/);
    await h.t.mutation(api.portal.sign, { token, hash: (await h.portal(id)).quote.hash, name: "Mariam", agreed: true });
    expect((await h.get(id)).lines[0].frozen!.includes).toEqual([{ name: "Repas", qty: 3 }]);
    await check(h, id);
    // déjà signé sans contenu gardé : l'empreinte ne bouge pas, le dossier s'ouvre
    await bare(id);
    expect((await h.portal(id)).state).toBe("ok");
    expect((await h.me.query(api.dossier.get, { id: (await h.get(id)).eventId! }))!.lines[0].source).toBe("Pack");
  });
  it("freezeLines ignore un contenu venu de l'écran", () => {
    const items = new Map([["i", { _id: "i", name: "Vrai", priceCents: 1, costCents: 5, source: "maison" as const }]]);
    const faux = { includes: [{ name: "Faux", qty: 9 }], leaves: [] };
    expect(freezeLines([{ key: "a", itemId: "i", name: "x", qty: 1, priceCents: 1, frozen: faux }], items)[0].frozen).toEqual({ includes: [], leaves: [{ itemId: "i", name: "Vrai", qty: 1, costCents: 5, source: "maison", vendorId: undefined, stockItemId: undefined }] });
  });
  it("un demi-centime ne se perd pas", () => {
    expect(lineTotal({ qty: 1.15, priceCents: 10 * 10 })).toBe(115);
    expect(lineTotal({ qty: 1.005 * 100, priceCents: 1 })).toBe(101);
  });
});

describe("avenants, avoirs et paiements", () => {
  it("une forte baisse se répartit : solde, puis facture à régler, puis remboursement", async () => {
    const h = await start();
    const { id } = await h.signed({ depositPct: 30 });
    const paid = (await h.all("invoices")).find((i) => i.kind === "acompte")!;
    await h.me.mutation(api.invoices.pay, { id: paid._id, on: now(), by: "virement" });
    await h.amend(id, (t) => ({ lines: [{ ...t.lines[0], priceCents: 20000 }] }));
    await check(h, id);
    const l = await h.all("invoices");
    expect(l.find((i) => i.kind === "solde")!.status).toBe("annulee");
    expect(l.find((i) => i.kind === "avoir")).toMatchObject({ amountCents: 20000 - paid.amountCents, refInvoiceId: paid._id, status: "emise" });
    // un remboursement n'est pas un retard
    at("2027-04-25");
    expect((await h.me.query(api.quotes.totals, {})).late).toEqual({ cents: 0, n: 0 });
  });
  it("un avoir déduit d'une facture impayée baisse le retard, et ne se rembourse pas seul", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const first = (await h.all("invoices")).find((i) => i.kind === "acompte")!;
    const { value: creditId } = await h.me.mutation(api.invoices.credit, { id: first._id, cents: 35000, redo: false });
    await check(h, id, 35000);
    await expect(h.me.mutation(api.invoices.pay, { id: creditId, on: now(), by: "virement" })).rejects.toThrow(/rien à rembourser/);
    at("2027-03-20");
    expect((await h.me.query(api.quotes.totals, {})).late).toEqual({ cents: 100000, n: 1 });
    expect((await h.me.query(api.dossier.get, { id: eventId }))!.actions[0].detail).toMatch(/^1\D?000/);
    await h.me.mutation(api.invoices.pay, { id: first._id, on: now(), by: "virement" });
    await expect(h.me.mutation(api.invoices.unpay, { id: creditId })).rejects.toThrow(/déduit du paiement/);
    await h.me.mutation(api.invoices.unpay, { id: first._id });
    expect((await h.get(creditId)).status).toBe("emise");
  });
  it("refaire une facture payée n'en réclame pas le paiement", async () => {
    const h = await start();
    const { id } = await h.signed();
    const first = (await h.all("invoices")).find((i) => i.kind === "acompte")!;
    await h.me.mutation(api.invoices.pay, { id: first._id, on: now(), by: "virement" });
    at("2027-03-02");
    await h.me.mutation(api.invoices.credit, { id: first._id, cents: first.amountCents, redo: true });
    await check(h, id);
    expect(((await h.portal(id)) as SignedView).invoices.every((i) => i.owedCents === 0)).toBe(true);
  });
  it("une commande négociée, ou annulée à la main, ne revient pas avec une modification qui ne la concerne pas", async () => {
    const h = await start();
    const { id } = await h.signed();
    const of = async (v: Id<"vendors">) => (await h.all("orders")).filter((o) => o.vendorId === v);
    const [food] = await of(h.ids.traiteur);
    const [music] = await of(h.ids.dj);
    await h.me.mutation(api.orders.update, { id: food._id, vendorId: food.vendorId, eventId: food.eventId, lines: [{ ...food.lines[0], unitCents: 1700 }], neededOn: food.neededOn });
    await h.me.mutation(api.orders.cancel, { id: music._id } as never);
    await h.amend(id, () => ({ discountCents: 1000 }));
    expect((await of(h.ids.traiteur))[0].totalCents).toBe(68000);
    expect((await of(h.ids.dj)).map((o) => o.status)).toEqual(["annulee"]);
    await h.amend(id, (t) => ({ lines: t.lines.map((l) => (l.key === "b" ? { ...l, qty: 50 } : l)) }));
    expect((await of(h.ids.traiteur))[0].totalCents).toBe(85000);
  });
  it("l'horaire corrigé dans le dossier survit à l'accord d'une modification préparée avant", async () => {
    const h = await start();
    const { id, eventId } = await h.signed();
    const { id: am } = await h.amend(id, () => ({ discountCents: 1000 }), false);
    await h.me.mutation(api.dossier.saveDetails, { id: eventId, name: "Fête", startTime: "19:00", endTime: "03:00" });
    await h.me.mutation(api.amendments.signPaper, { id: am, name: "Mariam", day: now() });
    expect(await h.get(eventId)).toMatchObject({ startTime: "19:00", endTime: "03:00" });
  });
  it("la caution d'un événement annulé se rend", async () => {
    const h = await start();
    const { eventId } = await h.signed();
    await h.me.mutation(api.dossier.receiveCaution, { id: eventId, cents: 50000, method: "cheque", on: now() });
    await h.me.mutation(api.dossier.cancel, { id: eventId });
    expect((await h.me.query(api.home.today, {})).todos.some((x) => x.title === "Rendre la caution")).toBe(true);
    await h.me.mutation(api.dossier.returnCaution, { id: eventId, keptCents: 0, on: now() });
    expect((await h.me.query(api.home.today, {})).todos.some((x) => x.title === "Rendre la caution")).toBe(false);
  });
  it("une année nouvelle, à Paris, recommence les numéros à 1", async () => {
    const h = await start();
    at("2027-12-31", "22:30");
    await h.signed();
    at("2027-12-31", "23:30");
    const { id } = await h.signed({ eventDate: "2028-04-01", validUntil: "2028-01-30" });
    expect((await h.all("invoices")).filter((i) => i.number).map((i) => i.number)).toEqual(["F-2027-001", "F-2028-001"]);
    expect((await h.get(id)).number).toBe("D-2028-001");
  });
});

describe("annuler une action", () => {
  it("une facture envoyée depuis par une autre action ne disparaît pas", async () => {
    const h = await start();
    const id = await h.sent();
    const { undoId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() });
    const first = (await h.all("invoices")).find((i) => i.number)!;
    await h.me.mutation(api.invoices.send, { id: first._id });
    await expect(h.undo(undoId)).rejects.toThrow(/déjà partie chez le client/);
    await check(h, id);
  });
  it("sinon le numéro est rendu : pas de trou", async () => {
    const h = await start();
    const id = await h.sent();
    await h.undo((await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() })).undoId);
    await check(h, id);
    await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() });
    expect((await h.all("invoices")).find((i) => i.number)!.number).toBe("F-2027-001");
    await check(h, id);
  });
  it("une signature ne s'annule plus si le dossier a reçu une dépense ou une modification", async () => {
    const h = await start();
    const id = await h.sent();
    const { undoId, value: eventId } = await h.me.mutation(api.quotes.signPaper, { id, name: "Mariam", day: now() });
    await h.me.mutation(api.dossier.saveExpense, { eventId, label: "Fleurs", category: "Autre", cents: 100, on: now() });
    await expect(h.undo(undoId)).rejects.toThrow(/depuis/);
  });
  it("un événement annulé ne reprend pas une date donnée à un autre", async () => {
    const h = await start();
    const { eventId } = await h.signed();
    const { undoId } = await h.me.mutation(api.dossier.cancel, { id: eventId });
    await h.signed({ eventName: "Une autre fête" });
    await expect(h.undo(undoId)).rejects.toThrow(/./);
    expect((await h.get(eventId)).status).toBe("annule");
  });
  it("un client tout juste créé ne s'efface pas s'il a déjà un devis", async () => {
    const h = await start();
    const { value, undoId } = await h.me.mutation(api.clients.create, { name: "Zoé", kind: "particulier" } as never);
    await h.create({ clientId: value as Id<"clients"> });
    await expect(h.undo(undoId)).rejects.toThrow(/depuis/);
  });
  it("un message en cours d'envoi ne part qu'une fois et bloque l'annulation", async () => {
    Object.assign(process.env, MAIL);
    const h = await start();
    const posts: string[] = [];
    let during: Promise<unknown> | undefined;
    const id = await h.create();
    const { undoId } = await h.me.mutation(api.quotes.send, { id });
    vi.stubGlobal("fetch", async (url: string) => {
      posts.push(url);
      during = h.undo(undoId).then(() => "annulé", (e) => String(e));
      await during;
      return new Response("{}");
    });
    const mail = (await h.all("emails"))[0]._id;
    await h.t.action(internal.outbox.send, { id: mail });
    await h.t.action(internal.outbox.send, { id: mail });
    expect(posts).toHaveLength(1);
    expect(await during).toMatch(/déjà parti/);
    expect((await h.get(mail)).status).toBe("envoye");
  });
  it("un envoi interrompu redevient visible le lendemain", async () => {
    Object.assign(process.env, MAIL);
    const h = await start();
    await h.sent();
    const mail = (await h.all("emails"))[0]._id;
    await h.t.mutation(internal.outbox.claim_, { id: mail });
    at("2027-03-02", "05:00");
    await h.t.mutation(internal.daily.run, {});
    expect(await h.get(mail)).toMatchObject({ status: "echec" });
  });
});
