/** Catalogue : prestations vendues, packs, éléments internes. Un devis garde son propre prix : le changer ici ne le touche pas. */
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { unitCost, type CatalogLike } from "../shared/catalog";
import { CATEGORIES } from "../shared/labels";
import { rate, toHt, type Vat } from "../shared/money";
import { fail, mutation, query, requireAdmin, type UserMutationCtx, type UserQueryCtx } from "./lib/functions";
import { catalogMap, clean, log, money, must, optional, todayParis } from "./model/core";
import { CATALOGUE_2026 } from "./model/catalogue2026";
import { settingsOf } from "./model/settings";
import { vSource } from "./schema";

type Items = Map<string, Doc<"catalogItems"> & CatalogLike>;

export interface CatalogRow extends Doc<"catalogItems"> {
  /** Coût d'une unité, éléments compris, hors taxes. */
  unitCostCents: number;
  /** Un coût manque, ici ou dans un élément du pack : la marge affichée serait fausse. */
  costMissing: boolean;
  /** Marge d'une unité, hors taxes, et sa part du prix hors taxes. Absentes pour l'équipe. */
  marginCents: number | null;
  marginPct: number | null;
  vendorName?: string;
  stock?: { name: string; available: number; place?: string; toCount: boolean };
  /** Composition lisible d'un pack. */
  parts: { itemId: Id<"catalogItems">; name: string; qty: number; costCents: number; costMissing: boolean; internal: boolean }[];
}

const missing = (id: string, items: Items, path: readonly string[] = []): boolean => {
  const it = items.get(id);
  if (!it || path.includes(id)) return false;
  return it.components?.length ? it.components.some((c) => missing(c.itemId, items, [...path, id])) : !!it.costPending;
};

export const vatOfSettings = async (ctx: QueryCtx): Promise<Vat> => {
  const s = await settingsOf(ctx);
  return { mode: s.vatMode, rateBp: s.vatRateBp };
};

export async function catalogRows(ctx: UserQueryCtx): Promise<CatalogRow[]> {
  const admin = ctx.user.role === "admin";
  const [items, vendors, stock, vat] = await Promise.all([catalogMap(ctx), ctx.db.query("vendors").collect(), ctx.db.query("stockItems").collect(), vatOfSettings(ctx)]);
  const rank = (c: string) => (CATEGORIES as readonly string[]).indexOf(c) + 1 || 99;
  return [...items.values()]
    .map((i): CatalogRow => {
      const unitCostCents = unitCost(i._id, items);
      const ht = toHt(i.priceCents, vat);
      const s = i.stockItemId ? stock.find((x) => x._id === i.stockItemId) : undefined;
      return {
        ...i, unitCostCents, costMissing: missing(i._id, items), marginCents: admin ? ht - unitCostCents : null, marginPct: admin ? rate(ht - unitCostCents, ht) : null,
        vendorName: i.vendorId ? vendors.find((x) => x._id === i.vendorId)?.name : undefined,
        stock: s ? { name: s.name, available: s.owned - s.broken, place: s.place, toCount: !!s.toCount } : undefined,
        parts: (i.components ?? []).flatMap((c) => {
          const p = items.get(c.itemId);
          return p ? [{ itemId: c.itemId, name: p.name, qty: c.qty, costCents: Math.round(unitCost(c.itemId, items) * c.qty), costMissing: missing(c.itemId, items), internal: !!p.internal }] : [];
        }),
      };
    })
    .sort((a, b) => rank(a.category) - rank(b.category) || a.order - b.order);
}

/** Tout le catalogue, dans l'ordre d'affichage, éléments internes et archives compris : l'écran choisit. */
export const list = query({ args: {}, handler: (ctx) => catalogRows(ctx) });

/** Ce que le formulaire propose : prestataires, matériel, régime de TVA. */
export const choices = query({
  args: {},
  handler: async (ctx) => {
    const [vat, vendors, stock] = await Promise.all([vatOfSettings(ctx), ctx.db.query("vendors").withIndex("by_name").collect(), ctx.db.query("stockItems").withIndex("by_name").collect()]);
    return {
      vat,
      vendors: vendors.filter((x) => !x.archivedAt).map((x) => ({ _id: x._id, name: x.name, trade: x.trade })),
      stock: stock.filter((x) => !x.archivedAt).map((x) => ({ _id: x._id, name: x.name })),
    };
  },
});

/** Les prestations qui contiennent celle-ci, directement ou par un autre pack. */
function containers(id: string, items: Items): Set<string> {
  const out = new Set<string>([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const i of items.values()) if (!out.has(i._id) && i.components?.some((c) => out.has(c.itemId))) grew = !!out.add(i._id);
  }
  out.delete(id);
  return out;
}

export const usage = query({
  args: { id: v.id("catalogItems") },
  handler: async (ctx, { id }) => {
    const items = await catalogMap(ctx);
    const packs = containers(id, items);
    const upcoming = await ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", todayParis())).collect();
    return {
      events: upcoming.filter((e) => (e.status === "confirme" || e.status === "option") && e.lines.some((l) => l.itemId && (l.itemId === id || packs.has(l.itemId)))).map((e) => ({ _id: e._id, name: e.name, date: e.date, option: e.status === "option" })),
      packs: [...packs].map((p) => items.get(p)!).filter((p) => !p.archivedAt).map((p) => ({ _id: p._id, name: p.name })),
    };
  },
});

const fields = {
  name: v.string(), category: v.string(), description: v.optional(v.string()), unit: v.string(), priceCents: v.number(),
  /** Absent : coût à renseigner. */
  costCents: v.optional(v.number()),
  source: vSource, vendorId: v.optional(v.id("vendors")), stockItemId: v.optional(v.id("stockItems")),
  /** Crée l'article correspondant dans le matériel. */
  newStock: v.optional(v.boolean()),
  components: v.optional(v.array(v.object({ itemId: v.id("catalogItems"), qty: v.number() }))),
  internal: v.optional(v.boolean()),
};

async function checked(ctx: UserMutationCtx, a: ObjectType<typeof fields>, old?: Doc<"catalogItems">) {
  const id = old?._id;
  const name = clean(a.name, 120);
  if (!name) throw fail("Donnez un nom à cette prestation.");
  if (!(CATEGORIES as readonly string[]).includes(a.category)) throw fail("Choisissez une catégorie.");
  const unit = clean(a.unit, 30);
  if (!unit) throw fail("Choisissez une unité.");
  const base = { name, category: a.category, description: optional(a.description, 600), unit, internal: a.internal || undefined, priceCents: a.internal ? 0 : money(a.priceCents, "Le prix") };
  if (a.components) {
    if (!a.components.length) throw fail("Ajoutez au moins un élément à ce pack.");
    const items = await catalogMap(ctx);
    const above = id ? containers(id, items) : new Set<string>();
    const seen = new Set<string>();
    for (const c of a.components) {
      const part = items.get(c.itemId);
      if (!part) throw fail("Un élément du pack n'existe plus. Retirez-le.");
      if (c.itemId === id || above.has(c.itemId)) throw fail(`« ${part.name} » contient déjà ce pack : il ne peut pas en faire partie.`);
      if (seen.has(c.itemId)) throw fail(`« ${part.name} » est présent deux fois. Gardez une seule ligne.`);
      if (!(c.qty > 0 && c.qty <= 100_000)) throw fail(`Indiquez une quantité pour « ${part.name} ».`);
      seen.add(c.itemId);
    }
    // le coût d'un pack est celui de ses éléments
    return { ...base, source: "maison" as const, components: a.components, costCents: 0, costPending: undefined, vendorId: undefined, stockItemId: undefined };
  }
  if (a.source === "prestataire" && a.vendorId) await must(ctx, a.vendorId, "Ce prestataire");
  let stockItemId = a.source === "stock" ? a.stockItemId : undefined;
  if (stockItemId) await must(ctx, stockItemId, "Ce matériel");
  else if (a.source === "stock" && a.newStock) stockItemId = await ctx.db.insert("stockItems", { name, category: a.category, owned: 0, broken: 0, toCount: true });
  // l'équipe change tout sauf le coût : il reste celui d'avant, ou à renseigner par l'administration
  const known = old && !old.costPending && !old.components?.length ? old.costCents : undefined;
  const admin = ctx.user.role === "admin";
  if (!admin && a.costCents !== undefined && a.costCents !== known) throw fail("Seule la personne qui administre le hub peut changer un coût.");
  const cost = admin ? a.costCents : known;
  return {
    ...base, source: a.source, components: undefined, costCents: cost === undefined ? 0 : money(cost, "Le coût"), costPending: cost === undefined ? true : undefined,
    vendorId: a.source === "prestataire" ? a.vendorId : undefined, stockItemId,
  };
}

const nextOrder = async (ctx: MutationCtx): Promise<number> => (await ctx.db.query("catalogItems").collect()).reduce((a, i) => Math.max(a, i.order), -1) + 1;

export const create = mutation({ args: fields, handler: async (ctx, a) => ctx.db.insert("catalogItems", { ...(await checked(ctx, a)), order: await nextOrder(ctx) }) });

export const update = mutation({
  args: { id: v.id("catalogItems"), ...fields },
  handler: async (ctx, { id, ...a }) => {
    await ctx.db.patch(id, await checked(ctx, a, await must(ctx, id, "Cette prestation")));
    return id;
  },
});

/** Renseigne plusieurs coûts d'un coup, après l'import du catalogue. */
export const setCosts = mutation({
  args: { rows: v.array(v.object({ id: v.id("catalogItems"), costCents: v.number() })) },
  handler: async (ctx, { rows }) => {
    requireAdmin(ctx.user);
    for (const r of rows) {
      const i = await must(ctx, r.id, "Cette prestation");
      if (i.components?.length) throw fail(`« ${i.name} » est un pack : son coût vient de ses éléments.`);
      await ctx.db.patch(r.id, { costCents: money(r.costCents, `Le coût de « ${i.name} »`), costPending: undefined });
    }
    return rows.length;
  },
});

export const duplicate = mutation({
  args: { id: v.id("catalogItems") },
  handler: async (ctx, { id }) => {
    const { _id, _creationTime, archivedAt, ...doc } = await must(ctx, id, "Cette prestation");
    void [_id, _creationTime, archivedAt];
    return ctx.db.insert("catalogItems", { ...doc, name: clean(`${doc.name}, copie`, 120), order: await nextOrder(ctx) });
  },
});

export const archive = mutation({
  args: { id: v.id("catalogItems"), archived: v.boolean() },
  handler: async (ctx, { id, archived }) => {
    await must(ctx, id, "Cette prestation");
    await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
    return null;
  },
});

/** Le catalogue 2026 du site, avec ses vrais prix. Coûts, prestataires et quantités possédées restent à renseigner. */
export const importCatalogue2026 = mutation({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("catalogItems").first()) throw fail("Votre catalogue contient déjà des prestations. L'import ne sert qu'à le remplir au départ.");
    const ids = new Map<string, Id<"catalogItems">>();
    const todo = [...CATALOGUE_2026].sort((a, b) => Number(!!a.components) - Number(!!b.components));
    for (const i of todo) {
      const stockItemId = i.source === "stock" ? await ctx.db.insert("stockItems", { name: i.name, category: i.category, owned: 0, broken: 0, toCount: true }) : undefined;
      ids.set(i.key, await ctx.db.insert("catalogItems", {
        name: i.name, category: i.category, description: i.description, unit: i.unit, priceCents: i.priceCents, costCents: 0, costPending: i.components ? undefined : true, source: i.source, stockItemId,
        components: i.components?.map(([k, qty]) => ({ itemId: ids.get(k)!, qty })), internal: i.internal, order: CATALOGUE_2026.indexOf(i),
      }));
    }
    await log(ctx, { kind: "catalogue", text: "Catalogue 2026 importé", by: "equipe", userId: ctx.user._id });
    return ids.size;
  },
});
