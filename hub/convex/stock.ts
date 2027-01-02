/** Matériel de la maison : ce qui est possédé, ce que demandent les événements à venir, ce qu'il faut louer. */
import { v, type ObjectType } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { stockNeeds } from "../shared/catalog";
import { isDay } from "../shared/dates";
import { CATEGORIES } from "../shared/labels";
import { fail, mutation, query } from "./lib/functions";
import { catalogMap, clean, log, money, must, nextNumber, optional, todayParis } from "./model/core";
import { availableOn, shortages } from "./model/dossier";

const WHAT = "Cet article";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const [stock, events, orders, items, vendors] = await Promise.all([ctx.db.query("stockItems").withIndex("by_name").collect(), ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", today)).collect(), ctx.db.query("orders").collect(), catalogMap(ctx), ctx.db.query("vendors").collect()]);
    const coming = events.filter((e) => e.kind === "evenement" && (e.status === "confirme" || e.status === "option")).map((e) => ({ e, need: stockNeeds(e.lines, items) })).filter((x) => x.need.size > 0);
    const rentals = orders.filter((o) => o.rental && o.status !== "annulee");
    const lack = shortages(events, stock, rentals, items);
    const byDay = new Map<string, typeof coming>();
    for (const x of coming) byDay.set(x.e.date, [...(byDay.get(x.e.date) ?? []), x]);
    /** Ordre du catalogue, pour retrouver les articles où on les attend. */
    const rank = (c: string) => (CATEGORIES as readonly string[]).indexOf(c) + 1 || 99;
    return {
      days: [...byDay].map(([date, list]) => ({ date, option: list.every((x) => x.e.status === "option"), events: list.map((x) => x.e.name) })),
      shortages: lack.map((s) => {
        const item = stock.find((x) => x._id === s.stockItemId)!;
        return { ...s, missing: Math.ceil(s.missing), events: coming.filter((x) => s.eventIds.includes(x.e._id) && x.need.has(s.stockItemId)).map((x) => x.e.name), rentVendorId: item.rentVendorId, rentCents: item.rentCents };
      }),
      items: stock.map((s) => ({
        ...s, available: s.owned - s.broken, rentVendorName: vendors.find((x) => x._id === s.rentVendorId)?.name,
        usedBy: [...items.values()].filter((i) => i.stockItemId === s._id && !i.archivedAt).map((i) => ({ _id: i._id, name: i.name })),
        rentals: rentals.filter((o) => o.rental?.stockItemId === s._id && (o.neededOn ?? today) >= today).map((o) => ({ _id: o._id, number: o.number, status: o.status, qty: o.rental!.qty, neededOn: o.neededOn })),
        /** Une case par jour de `days`. Une option se montre sans compter dans les manques. */
        needs: [...byDay].map(([date, list]) => {
          const firm = list.filter((x) => x.e.status === "confirme");
          const sum = (xs: typeof list) => xs.reduce((a, x) => a + (x.need.get(s._id) ?? 0), 0);
          const ids = new Set<string>(firm.map((x) => x.e._id));
          return { date, needed: sum(firm), optional: sum(list) - sum(firm), missing: Math.ceil(lack.find((l) => l.date === date && l.stockItemId === s._id)?.missing ?? 0), rented: availableOn(s, rentals, ids) - (s.owned - s.broken), events: list.filter((x) => x.need.has(s._id)).map((x) => ({ _id: x.e._id, name: x.e.name, qty: x.need.get(s._id)!, option: x.e.status === "option" })) };
        }),
      })).sort((a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name, "fr")),
      vendors: vendors.filter((x) => !x.archivedAt).map((x) => ({ _id: x._id, name: x.name, trade: x.trade })).sort((a, b) => Number(b.trade === "Matériel") - Number(a.trade === "Matériel") || a.name.localeCompare(b.name, "fr")),
    };
  },
});

/** Sorties d'un article : ce qui est parti, revenu, resté manquant. */
export const history = query({
  args: { id: v.id("stockItems") },
  handler: async (ctx, { id }) => {
    const rows = await Promise.all((await ctx.db.query("gear").withIndex("by_stock", (q) => q.eq("stockItemId", id)).collect()).filter((g) => g.out).map(async (g) => {
      const e = await ctx.db.get(g.eventId);
      return e ? [{ _id: g._id, event: { _id: e._id, name: e.name, date: e.date }, back: g.back, missing: g.missing }] : [];
    }));
    return rows.flat().sort((a, b) => b.event.date.localeCompare(a.event.date));
  },
});

const fields = { name: v.string(), category: v.string(), owned: v.number(), broken: v.number(), place: v.optional(v.string()), rentVendorId: v.optional(v.id("vendors")), rentCents: v.optional(v.number()), notes: v.optional(v.string()) };

const whole = (n: number, what: string): number => {
  if (!Number.isInteger(n) || n < 0 || n > 100_000) throw fail(`${what} doit être un nombre entier.`);
  return n;
};
async function checked(ctx: MutationCtx, a: ObjectType<typeof fields>) {
  const name = clean(a.name, 120);
  if (!name) throw fail("Donnez un nom à cet article.");
  if (!(CATEGORIES as readonly string[]).includes(a.category)) throw fail("Choisissez une catégorie.");
  const owned = whole(a.owned, "La quantité possédée");
  const broken = whole(a.broken, "La quantité abîmée");
  if (broken > owned) throw fail("Il ne peut pas y avoir plus d'articles abîmés que possédés.");
  if (a.rentVendorId) await must(ctx, a.rentVendorId, "Ce loueur");
  return { name, category: a.category, owned, broken, place: optional(a.place, 80), rentVendorId: a.rentVendorId, rentCents: a.rentCents === undefined ? undefined : money(a.rentCents, "Le prix de location"), notes: optional(a.notes, 2000), toCount: undefined };
}

export const create = mutation({ args: fields, handler: async (ctx, a) => ctx.db.insert("stockItems", await checked(ctx, a)) });
export const update = mutation({
  args: { id: v.id("stockItems"), ...fields },
  handler: async (ctx, { id, ...a }) => {
    await must(ctx, id, WHAT);
    await ctx.db.patch(id, await checked(ctx, a));
    return id;
  },
});

/** Boutons plus et moins du tableau. */
export const adjust = mutation({
  args: { id: v.id("stockItems"), by: v.number() },
  handler: async (ctx, { id, by }) => {
    const s = await must(ctx, id, WHAT);
    if (!Number.isInteger(by) || Math.abs(by) > 1000) throw fail("Cette quantité n'est pas valable.");
    const owned = s.owned + by;
    if (owned < s.broken) throw fail(s.broken ? `${s.broken} sont notés abîmés. Mettez-les d'abord au rebut ou réparez-les.` : "La quantité est déjà à zéro.");
    await ctx.db.patch(id, { owned, toCount: undefined });
    return owned;
  },
});

/** Renseigne plusieurs quantités d'un coup, après l'import du catalogue. */
export const setCounts = mutation({
  args: { rows: v.array(v.object({ id: v.id("stockItems"), owned: v.number() })) },
  handler: async (ctx, { rows }) => {
    for (const r of rows) {
      const s = await must(ctx, r.id, WHAT);
      const owned = whole(r.owned, `La quantité de « ${s.name} »`);
      if (owned < s.broken) throw fail(`« ${s.name} » : ${s.broken} sont notés abîmés, la quantité ne peut pas être plus petite.`);
      await ctx.db.patch(r.id, { owned, toCount: undefined });
    }
    return rows.length;
  },
});

/** Signale des articles abîmés, réparés, ou mis au rebut. */
export const condition = mutation({
  args: { id: v.id("stockItems"), move: v.union(v.literal("abime"), v.literal("repare"), v.literal("rebut")), qty: v.number() },
  handler: async (ctx, { id, move, qty }) => {
    const s = await must(ctx, id, WHAT);
    if (whole(qty, "La quantité") === 0) throw fail("Indiquez combien d'articles sont concernés.");
    if (move === "abime" && qty > s.owned - s.broken) throw fail(`Il n'y a que ${s.owned - s.broken} articles en bon état.`);
    if (move !== "abime" && qty > s.broken) throw fail(s.broken ? `Seuls ${s.broken} articles sont notés abîmés.` : "Aucun article n'est noté abîmé.");
    await ctx.db.patch(id, move === "abime" ? { broken: s.broken + qty } : move === "repare" ? { broken: s.broken - qty } : { broken: s.broken - qty, owned: s.owned - qty });
    return null;
  },
});

export const archive = mutation({
  args: { id: v.id("stockItems"), archived: v.boolean() },
  handler: async (ctx, { id, archived }) => {
    await must(ctx, id, WHAT);
    if (archived) {
      const used = (await ctx.db.query("catalogItems").withIndex("by_stock", (q) => q.eq("stockItemId", id)).collect()).find((i) => !i.archivedAt);
      if (used) throw fail(`« ${used.name} », dans le catalogue, utilise cet article. Archivez d'abord cette prestation.`);
    }
    await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
    return null;
  },
});

/** Prépare la commande de location de ce qui manque ce jour-là. Le manque est recalculé ici : deux clics ne louent pas deux fois. */
export const rent = mutation({
  args: { id: v.id("stockItems"), date: v.string(), vendorId: v.optional(v.id("vendors")), unitCents: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const s = await must(ctx, a.id, WHAT);
    if (!isDay(a.date)) throw fail("Cette date n'est pas valable.");
    const [events, orders, items] = await Promise.all([ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", a.date)).collect(), ctx.db.query("orders").collect(), catalogMap(ctx)]);
    const lack = shortages(events, [s], orders.filter((o) => o.rental), items)[0];
    if (!lack) throw fail("Il ne manque plus rien pour ce jour.");
    const vendorId = a.vendorId ?? s.rentVendorId;
    const unitCents = a.unitCents ?? s.rentCents;
    if (!vendorId) throw fail("Choisissez chez qui louer.");
    if (unitCents === undefined) throw fail("Indiquez le prix de location.");
    const vendor = await must(ctx, vendorId, "Ce loueur");
    if (vendor.archivedAt) throw fail(`${vendor.name} est archivé. Choisissez un autre loueur.`);
    const event = events.find((e): e is Doc<"events"> => e.status === "confirme" && stockNeeds(e.lines, items).has(s._id))!;
    const qty = Math.ceil(lack.missing);
    const totalCents = qty * money(unitCents, "Le prix de location");
    const number = await nextNumber(ctx, "commande");
    const orderId = await ctx.db.insert("orders", { number, vendorId, eventId: event._id, status: "a_envoyer", title: `Location, ${s.name} × ${qty}`, lines: [{ name: `Location, ${s.name}`, qty, unitCents }], totalCents, neededOn: a.date, auto: false, rental: { stockItemId: s._id, qty } });
    if (a.vendorId) await ctx.db.patch(s._id, { rentVendorId: vendorId, rentCents: unitCents });
    await log(ctx, { kind: "commande", text: `Location de ${qty} × ${s.name} préparée chez ${vendor.name}`, by: "equipe", userId: ctx.user._id, eventId: event._id });
    return orderId;
  },
});
