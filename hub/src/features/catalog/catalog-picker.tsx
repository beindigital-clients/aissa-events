"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { PlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { CatalogRow } from "@convex/catalog";
import { Money, Pick, Rows, SearchField, matches } from "@/components/kit";
import { formatQty } from "@shared/money";

const ALL = "Toutes les catégories";

/**
 * Choix d'une prestation à vendre, dans un panneau ou une page. Reste ouvert après un choix, pour en ajouter plusieurs.
 * `added` : quantité déjà présente au devis, par prestation.
 */
export function CatalogPicker({ onPick, added }: { onPick: (item: CatalogRow) => void; added?: ReadonlyMap<string, number> }) {
  const all = useQuery(api.catalog.list, {});
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState(ALL);
  if (!all) return <Rows n={8} className="p-0" />;
  const items = all.filter((i) => !i.internal && !i.archivedAt);
  const categories = [...new Set(items.map((i) => i.category))];
  const shown = items.filter((i) => (category === ALL || i.category === category) && matches(term, i.name, i.category, i.description));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <SearchField value={term} onChange={setTerm} placeholder="Chercher une prestation" className="min-w-0 flex-1 basis-52 sm:w-auto" />
        <Pick value={category} onChange={setCategory} options={[ALL, ...categories]} label="Catégorie" className="basis-48 max-sm:flex-1" />
      </div>
      {shown.length === 0 ? <p className="py-6 text-center text-muted-foreground">{items.length ? "Aucune prestation ne correspond." : "Le catalogue est vide."}</p> : null}
      {categories.map((c) => {
        const rows = shown.filter((i) => i.category === c);
        return rows.length ? (
          <section key={c} aria-label={c} className="flex flex-col">
            <h3 className="pb-1 text-xs font-medium text-muted-foreground">{c}</h3>
            <ul className="flex flex-col divide-y border-y">
              {rows.map((i) => {
                const n = added?.get(i._id);
                return (
                  <li key={i._id}>
                    <button type="button" onClick={() => onPick(i)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                      <PlusIcon aria-hidden className="size-4 shrink-0 text-primary" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">{i.name}</span>
                        {i.description ? <span className="line-clamp-2 text-xs text-muted-foreground">{i.description}</span> : null}
                        {n ? <span className="text-xs font-medium text-tone-green">{formatQty(n)} au devis</span> : null}
                      </span>
                      <span className="flex shrink-0 flex-col items-end">
                        <Money cents={i.priceCents} className="font-medium" />
                        <span className="text-xs text-muted-foreground">par {i.unit}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null;
      })}
    </div>
  );
}
