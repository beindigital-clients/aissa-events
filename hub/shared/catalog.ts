/** Décomposition des prestations : une formule se détaille en éléments, chacun fourni par la maison, le stock ou un prestataire. */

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
}

export interface LineLike {
  itemId?: string;
  name: string;
  qty: number;
  priceCents: number;
  /** Coût unitaire, hors taxes : sert aux lignes libres (sans prestation du catalogue). */
  costCents?: number;
  vendorId?: string;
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

export const lineTotal = (l: Pick<LineLike, "qty" | "priceCents">): number => Math.round(l.qty * l.priceCents);
export const linesTotal = (lines: readonly Pick<LineLike, "qty" | "priceCents">[]): number => lines.reduce((a, l) => a + lineTotal(l), 0);

/** Éléments nécessaires pour ces lignes, quantités cumulées. Les formules imbriquées sont suivies, sans boucle. */
export function explode(lines: readonly LineLike[], items: ReadonlyMap<string, CatalogLike>): Leaf[] {
  const out = new Map<string, Leaf>();
  const add = (leaf: Leaf) => {
    const had = out.get(leaf.key);
    if (had) had.qty += leaf.qty;
    else out.set(leaf.key, { ...leaf });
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
    if (l.itemId && items.has(l.itemId)) visit(l.itemId, l.qty, []);
    else add({ key: `libre:${i}`, name: l.name, qty: l.qty, costCents: l.costCents ?? 0, source: l.vendorId ? "prestataire" : "maison", vendorId: l.vendorId });
  });
  return [...out.values()];
}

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
  for (const leaf of explode(lines, items)) if (leaf.source === "stock" && leaf.stockItemId) out.set(leaf.stockItemId, (out.get(leaf.stockItemId) ?? 0) + leaf.qty);
  return out;
}

export interface LineChange {
  name: string;
  kind: "ajoute" | "modifie" | "retire";
  detail: string;
  diffCents: number;
}

/** Ce qui change entre deux versions d'un devis, ligne par ligne. */
export function diffLines(before: readonly (LineLike & { key: string })[], after: readonly (LineLike & { key: string })[], fmt: (cents: number) => string, qty: (n: number) => string): LineChange[] {
  const out: LineChange[] = [];
  const old = new Map(before.map((l) => [l.key, l]));
  for (const l of after) {
    const p = old.get(l.key);
    if (!p) out.push({ name: l.name, kind: "ajoute", detail: `${qty(l.qty)} × ${fmt(l.priceCents)}`, diffCents: lineTotal(l) });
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
