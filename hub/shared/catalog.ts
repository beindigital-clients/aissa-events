/** Décomposition des prestations : une formule se détaille en éléments, chacun fourni par la maison, le stock ou un prestataire. */
import { formatQty } from "./money";

export type SourceKind = "maison" | "stock" | "prestataire";

export interface CatalogLike {
  _id: string;
  name: string;
  priceCents: number;
  costCents: number;
  source: SourceKind;
  vendorId?: string;
  stockItemId?: string;
  components?: { itemId: string; qty: number }[];
  internal?: boolean;
}

/** Un élément nécessaire pour une unité de la ligne. */
export type FrozenLeaf = Omit<Leaf, "key">;
/** La composition d'une ligne au moment de l'envoi : `includes` se montre au client, `leaves` sert aux coûts, aux commandes et au matériel. */
export interface Frozen {
  includes: { name: string; qty: number }[];
  leaves: FrozenLeaf[];
}

export interface LineLike {
  itemId?: string;
  name: string;
  qty: number;
  priceCents: number;
  /** Coût unitaire, hors taxes : sert aux lignes libres (sans prestation du catalogue). */
  costCents?: number;
  vendorId?: string;
  /** Absente d'un brouillon, et d'un devis parti avant que la composition soit gardée : le catalogue du jour répond alors. */
  frozen?: Frozen;
}

export interface Leaf {
  /** Identifiant de la prestation, ou `libre:<rang>` pour une ligne libre. */
  key: string;
  itemId?: string;
  name: string;
  qty: number;
  costCents: number;
  source: SourceKind;
  vendorId?: string;
  stockItemId?: string;
}

/** Quantité sans poussière de calcul : 1,1 × 10 font 11, pas 11,000000000000002. */
const tidy = (qty: number): number => Math.round(qty * 1e6) / 1e6;
/** La quantité a deux décimales au plus : compter en centièmes évite de perdre un centime sur un demi. */
export const lineTotal = (l: Pick<LineLike, "qty" | "priceCents">): number => Math.round((Math.round(l.qty * 100) * l.priceCents) / 100);
export const linesTotal = (lines: readonly Pick<LineLike, "qty" | "priceCents">[]): number => lines.reduce((a, l) => a + lineTotal(l), 0);

/** Éléments nécessaires pour ces lignes, quantités cumulées. Une composition gardée passe avant le catalogue. Les formules imbriquées sont suivies, sans boucle. */
export function explode(lines: readonly LineLike[], items: ReadonlyMap<string, CatalogLike>): Leaf[] {
  const out = new Map<string, Leaf>();
  const add = (leaf: Leaf) => {
    // le même élément à un autre coût (ajouté plus tard, après un changement de tarif) reste à part
    const id = [leaf.key, leaf.costCents, leaf.source, leaf.vendorId, leaf.stockItemId].join("|");
    const had = out.get(id);
    if (had) had.qty = tidy(had.qty + leaf.qty);
    else out.set(id, { ...leaf, qty: tidy(leaf.qty) });
  };
  const visit = (id: string, qty: number, path: readonly string[]) => {
    const it = items.get(id);
    if (!it || path.includes(id)) return;
    if (it.components?.length) {
      for (const c of it.components) visit(c.itemId, qty * c.qty, [...path, id]);
      if (it.costCents > 0) add({ key: id, itemId: id, name: it.name, qty, costCents: it.costCents, source: it.source, vendorId: it.vendorId });
      return;
    }
    add({ key: id, itemId: id, name: it.name, qty, costCents: it.costCents, source: it.source, vendorId: it.vendorId, stockItemId: it.stockItemId });
  };
  lines.forEach((l, i) => {
    if (l.frozen) for (const leaf of l.frozen.leaves) add({ ...leaf, key: leaf.itemId ?? `libre:${i}`, qty: leaf.qty * l.qty });
    else if (l.itemId && items.has(l.itemId)) visit(l.itemId, l.qty, []);
    else add({ key: `libre:${i}`, name: l.name, qty: l.qty, costCents: l.costCents ?? 0, source: l.vendorId ? "prestataire" : "maison", vendorId: l.vendorId });
  });
  return [...out.values()];
}

/** Ce que comprend une formule, pour une unité. Les éléments internes (charges du lieu) ne se montrent pas. */
export function includesOf(l: Pick<LineLike, "itemId" | "frozen">, items: ReadonlyMap<string, CatalogLike>): Frozen["includes"] {
  if (l.frozen) return l.frozen.includes;
  return ((l.itemId && items.get(l.itemId)?.components) || []).flatMap((c) => {
    const it = items.get(c.itemId);
    return it && !it.internal ? [{ name: it.name, qty: c.qty }] : [];
  });
}

/** « 50 chaises Napoléon » s'écrit « 50 × chaise Napoléon » : aucun pluriel à deviner. */
const lower = (s: string): string => (/^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** « Comprend : 50 × chaise Napoléon, sonorisation. », ou rien. */
export const includesText = (includes: Frozen["includes"] | undefined): string => (includes?.length ? `Comprend : ${includes.map((c) => (c.qty === 1 ? lower(c.name) : `${formatQty(c.qty)} × ${lower(c.name)}`)).join(", ")}.` : "");

/**
 * Garde la composition de chaque ligne du catalogue. `base` : les lignes déjà signées. Une ligne qui en vient conserve la sienne, pour
 * qu'une modification ne change que ce qu'elle dit changer.
 */
export function freezeLines<L extends LineLike & { key: string }>(lines: readonly L[], items: ReadonlyMap<string, CatalogLike>, base: readonly (LineLike & { key: string })[] = []): L[] {
  return lines.map((l) => {
    const { frozen, ...bare } = l;
    void frozen;
    if (!l.itemId) return bare as L;
    const signed = base.find((b) => b.key === l.key && b.itemId === l.itemId)?.frozen;
    if (signed) return { ...l, frozen: signed };
    if (!items.has(l.itemId)) return bare as L;
    const one = { itemId: l.itemId, name: l.name, qty: 1, priceCents: 0 };
    const leaves = explode([one], items).map(({ key, ...leaf }): FrozenLeaf => (void key, leaf));
    return { ...bare, frozen: { includes: includesOf(one, items), leaves } } as L;
  });
}

/** Coût, fournisseur et matériel repris du catalogue du jour, sans toucher à la composition : à la signature, les commandes partent aux tarifs en cours. */
export const refreshCosts = <L extends LineLike & { key: string }>(lines: readonly L[], items: ReadonlyMap<string, CatalogLike>, base: readonly { key: string }[] = []): L[] =>
  lines.map((l) => {
    if (!l.frozen || base.some((b) => b.key === l.key)) return l;
    const leaves = l.frozen.leaves.map((leaf): FrozenLeaf => {
      const it = leaf.itemId ? items.get(leaf.itemId) : undefined;
      return it && !it.components?.length ? { itemId: leaf.itemId, name: leaf.name, qty: leaf.qty, costCents: it.costCents, source: it.source, vendorId: it.vendorId, stockItemId: it.stockItemId } : leaf;
    });
    return { ...l, frozen: { ...l.frozen, leaves } };
  });

export interface Costs {
  /** Coût par prestataire, hors taxes. */
  vendors: { vendorId: string; cents: number; leaves: Leaf[] }[];
  /** Coût du lieu et du matériel de la maison, hors taxes. */
  internalCents: number;
  totalCents: number;
}

export function costsOf(lines: readonly LineLike[], items: ReadonlyMap<string, CatalogLike>): Costs {
  const byVendor = new Map<string, { vendorId: string; cents: number; leaves: Leaf[] }>();
  let internalCents = 0;
  for (const leaf of explode(lines, items)) {
    const cents = Math.round(leaf.qty * leaf.costCents);
    if (leaf.source === "prestataire" && leaf.vendorId) {
      const v = byVendor.get(leaf.vendorId) ?? { vendorId: leaf.vendorId, cents: 0, leaves: [] };
      v.cents += cents;
      v.leaves.push(leaf);
      byVendor.set(leaf.vendorId, v);
    } else internalCents += cents;
  }
  const vendors = [...byVendor.values()];
  return { vendors, internalCents, totalCents: internalCents + vendors.reduce((a, v) => a + v.cents, 0) };
}

/** Coût unitaire d'une prestation, éléments compris. */
export const unitCost = (id: string, items: ReadonlyMap<string, CatalogLike>): number => {
  const it = items.get(id);
  return it ? costsOf([{ itemId: id, name: it.name, qty: 1, priceCents: 0 }], items).totalCents : 0;
};

/** Matériel de la maison nécessaire : quantité par article du stock. */
export function stockNeeds(lines: readonly LineLike[], items: ReadonlyMap<string, CatalogLike>): Map<string, number> {
  const out = new Map<string, number>();
  for (const leaf of explode(lines, items)) if (leaf.source === "stock" && leaf.stockItemId) out.set(leaf.stockItemId, tidy((out.get(leaf.stockItemId) ?? 0) + leaf.qty));
  return out;
}

export interface LineChange {
  name: string;
  kind: "ajoute" | "modifie" | "retire";
  detail: string;
  diffCents: number;
  /** Ce que comprend une formule ajoutée. */
  includes?: Frozen["includes"];
}

/** Ce qui change entre deux versions d'un devis, ligne par ligne. */
export function diffLines(before: readonly (LineLike & { key: string })[], after: readonly (LineLike & { key: string })[], fmt: (cents: number) => string, qty: (n: number) => string): LineChange[] {
  const out: LineChange[] = [];
  const old = new Map(before.map((l) => [l.key, l]));
  for (const l of after) {
    const p = old.get(l.key);
    if (!p) out.push({ name: l.name, kind: "ajoute", detail: `${qty(l.qty)} × ${fmt(l.priceCents)}`, diffCents: lineTotal(l), ...(l.frozen?.includes.length ? { includes: l.frozen.includes } : {}) });
    else if (p.qty !== l.qty || p.priceCents !== l.priceCents) {
      const parts: string[] = [];
      if (p.qty !== l.qty) parts.push(`${qty(p.qty)} devient ${qty(l.qty)}`);
      if (p.priceCents !== l.priceCents) parts.push(`${fmt(p.priceCents)} devient ${fmt(l.priceCents)}`);
      out.push({ name: l.name, kind: "modifie", detail: parts.join(", "), diffCents: lineTotal(l) - lineTotal(p) });
    } else if (p.name !== l.name) out.push({ name: l.name, kind: "modifie", detail: `remplace « ${p.name} »`, diffCents: 0 });
  }
  const kept = new Set(after.map((l) => l.key));
  for (const p of before) if (!kept.has(p.key)) out.push({ name: p.name, kind: "retire", detail: `${qty(p.qty)} × ${fmt(p.priceCents)}`, diffCents: -lineTotal(p) });
  return out;
}
