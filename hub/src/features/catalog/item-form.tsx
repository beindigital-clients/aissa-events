"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { XIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { CatalogRow } from "@convex/catalog";
import type { Id } from "@convex/_generated/dataModel";
import { Choice, MoneyInput, Pick, QtyInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { CATEGORIES, UNITS } from "@shared/labels";
import { formatCents, rate, toHt } from "@shared/money";
import type { SourceKind } from "@shared/catalog";
import { useAdmin } from "@/features/quotes/parts";
import { FormPanel } from "./pieces";

const NEW_STOCK = "nouveau";
const LATER = "plus-tard";

/** Création ou modification d'une prestation. `item` absent : création. */
export function ItemForm({ open, onClose, item, all, onSaved }: { open: boolean; onClose: () => void; item: CatalogRow | null; all: CatalogRow[]; onSaved: (id: string) => void }) {
  // le coût et la marge reviennent à l'administration
  const admin = useAdmin();
  const choices = useQuery(api.catalog.choices, {});
  const create = useSave(api.catalog.create);
  const update = useSave(api.catalog.update);
  const [tried, setTried] = useState(false);
  const [f, setF] = useState(() => ({
    kind: item?.components?.length ? "pack" : "simple",
    name: item?.name ?? "", category: item?.category ?? "", description: item?.description ?? "", unit: item?.unit ?? "forfait",
    price: item?.priceCents as number | undefined, cost: item && !item.costPending && !item.components?.length ? item.costCents : undefined,
    source: (item?.source ?? "maison") as SourceKind, vendorId: (item?.vendorId ?? LATER) as string, stockId: (item?.stockItemId ?? NEW_STOCK) as string,
    parts: item?.parts.map((p) => ({ itemId: p.itemId, qty: p.qty as number | undefined })) ?? [], internal: !!item?.internal,
  }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const pack = f.kind === "pack";
  const byId = new Map(all.map((i) => [i._id as string, i]));
  /** Ce qui contient déjà ce pack ne peut pas en faire partie. */
  const holds = (id: string): boolean => id === item?._id || !!byId.get(id)?.components?.some((c) => holds(c.itemId));
  const free = all.filter((i) => !i.archivedAt && !f.parts.some((p) => p.itemId === i._id) && !(item && holds(i._id)));
  const packCost = f.parts.reduce((a, p) => a + Math.round((byId.get(p.itemId)?.unitCostCents ?? 0) * (p.qty ?? 0)), 0);
  const cost = pack ? packCost : f.cost;
  const ht = choices && f.price !== undefined ? toHt(f.price, choices.vat) : undefined;
  const errors = {
    name: !f.name.trim() && "Donnez un nom.",
    category: !f.category && "Choisissez une catégorie.",
    price: !f.internal && f.price === undefined && "Indiquez le prix de vente. Zéro si c'est offert.",
    parts: pack && (!f.parts.length ? "Ajoutez au moins un élément." : f.parts.some((p) => !p.qty) && "Indiquez une quantité pour chaque élément."),
  };
  const show = (k: keyof typeof errors) => (tried && errors[k] ? errors[k] : undefined);
  const save = async () => {
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    const args = {
      name: f.name, category: f.category, description: f.description, unit: f.unit, priceCents: f.price ?? 0, costCents: admin ? f.cost : undefined, internal: f.internal, source: f.source,
      vendorId: f.vendorId === LATER ? undefined : (f.vendorId as Id<"vendors">), stockItemId: f.stockId === NEW_STOCK ? undefined : (f.stockId as Id<"stockItems">), newStock: f.stockId === NEW_STOCK,
      components: pack ? f.parts.map((p) => ({ itemId: p.itemId, qty: p.qty! })) : undefined,
    };
    const id = item ? await update.run({ id: item._id, ...args }, "Prestation modifiée.") : await create.run(args, "Prestation ajoutée au catalogue.");
    if (id) onSaved(id);
  };
  const vendors = choices?.vendors ?? [];
  const keptVendor = item?.vendorId && !vendors.some((x) => x._id === item.vendorId) ? [{ value: item.vendorId as string, label: `${item.vendorName ?? "Prestataire"} (archivé)` }] : [];
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void save()} title={item ? "Modifier la prestation" : "Nouvelle prestation"} submit={item ? "Enregistrer" : "Ajouter au catalogue"} pending={create.pending || update.pending}>
      <Choice label="Type de prestation" value={f.kind} onChange={(kind) => set({ kind })} options={[{ value: "simple", label: "Prestation simple" }, { value: "pack", label: "Pack composé" }]} />
      <FieldGroup>
        <Field data-invalid={!!show("name") || undefined}>
          <FieldLabel htmlFor="p-name">Nom</FieldLabel>
          <Input id="p-name" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} aria-invalid={!!show("name")} autoComplete="off" />
          <FieldError>{show("name")}</FieldError>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field data-invalid={!!show("category") || undefined}>
            <FieldLabel htmlFor="p-category">Catégorie</FieldLabel>
            <Pick id="p-category" value={f.category || undefined} onChange={(category) => set({ category })} options={CATEGORIES} invalid={!!show("category")} />
            <FieldError>{show("category")}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="p-unit">Vendue par</FieldLabel>
            <Pick id="p-unit" value={f.unit} onChange={(unit) => set({ unit })} options={(UNITS as readonly string[]).includes(f.unit) ? UNITS : [f.unit, ...UNITS]} />
          </Field>
        </div>
        {f.internal ? null : (
          <Field>
            <FieldLabel htmlFor="p-desc">Description pour le client</FieldLabel>
            <Textarea id="p-desc" value={f.description} onChange={(e) => set({ description: e.target.value })} maxLength={600} rows={3} />
          </Field>
        )}
      </FieldGroup>
      {pack ? (
        <Field data-invalid={!!show("parts") || undefined}>
          <FieldLabel htmlFor="p-add">Composition</FieldLabel>
          {f.parts.length ? (
            <ul className="divide-y border-y">
              {f.parts.map((p) => {
                const part = byId.get(p.itemId);
                const name = part?.name ?? "Élément supprimé";
                return (
                  <li key={p.itemId} className="flex items-center gap-2 py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{name}</span>
                      <span className="text-xs text-muted-foreground">{part?.costMissing ? "Coût à renseigner" : `${formatCents(Math.round((part?.unitCostCents ?? 0) * (p.qty ?? 0)))} HT`}</span>
                    </span>
                    <QtyInput qty={p.qty} onQty={(qty) => set({ parts: f.parts.map((x) => (x.itemId === p.itemId ? { ...x, qty } : x)) })} aria-label={`Quantité, ${name}`} aria-invalid={tried && !p.qty} className="w-24 shrink-0" />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Retirer ${name}`} onClick={() => set({ parts: f.parts.filter((x) => x.itemId !== p.itemId) })}><XIcon /></Button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <Pick id="p-add" key={f.parts.length} value={undefined} placeholder="Ajouter un élément" onChange={(id) => set({ parts: [...f.parts, { itemId: id as Id<"catalogItems">, qty: 1 }] })} options={free.map((i) => ({ value: i._id as string, label: i.internal ? `${i.name} (interne)` : i.name }))} />
          <FieldError>{show("parts")}</FieldError>
        </Field>
      ) : (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="p-source">Fournie par</FieldLabel>
            <Choice label="Fournie par" value={f.source} onChange={(source) => set({ source })} options={[{ value: "maison", label: "Aïssa Events" }, { value: "stock", label: "Matériel" }, { value: "prestataire", label: "Prestataire" }]} />
          </Field>
          {f.source === "prestataire" ? (
            <Field>
              <FieldLabel htmlFor="p-vendor">Prestataire</FieldLabel>
              <Pick id="p-vendor" value={f.vendorId} onChange={(vendorId) => set({ vendorId })} options={[{ value: LATER, label: "À choisir plus tard" }, ...keptVendor, ...vendors.map((x) => ({ value: x._id as string, label: `${x.name}, ${x.trade.toLowerCase()}` }))]} />
              <FieldDescription>{f.vendorId === LATER ? "Sans prestataire, aucune commande ne se prépare à la signature." : "Sa commande se prépare toute seule à la signature du devis."}</FieldDescription>
            </Field>
          ) : null}
          {f.source === "stock" ? (
            <Field>
              <FieldLabel htmlFor="p-stock">Article du matériel</FieldLabel>
              <Pick id="p-stock" value={f.stockId} onChange={(stockId) => set({ stockId })} options={[{ value: NEW_STOCK, label: "Créer un nouvel article" }, ...(choices?.stock ?? []).map((s) => ({ value: s._id as string, label: s.name }))]} />
              <FieldDescription>Le hub vérifie ainsi que vous en avez assez pour chaque événement.</FieldDescription>
            </Field>
          ) : null}
        </FieldGroup>
      )}
      <FieldGroup>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          {f.internal ? null : (
            <Field data-invalid={!!show("price") || undefined}>
              <FieldLabel htmlFor="p-price">Prix de vente TTC</FieldLabel>
              <MoneyInput id="p-price" cents={f.price} onCents={(price) => set({ price })} aria-invalid={!!show("price")} />
              <FieldError>{show("price")}</FieldError>
            </Field>
          )}
          {pack || !admin ? null : (
            <Field>
              <FieldLabel htmlFor="p-cost">Coût HT</FieldLabel>
              <MoneyInput id="p-cost" cents={f.cost} onCents={(c) => set({ cost: c })} placeholder="À renseigner" />
            </Field>
          )}
        </div>
        {admin && !f.internal && ht !== undefined && cost !== undefined ? (
          <p role="status" className="rounded-lg bg-muted px-4 py-3">
            {pack ? <>Coût des éléments : <strong className="font-semibold">{formatCents(cost)} HT</strong>. </> : null}
            Marge : <strong className="font-semibold">{formatCents(ht - cost)} HT</strong>{ht > 0 ? `, soit ${rate(ht - cost, ht)} % du prix` : ""}.
          </p>
        ) : null}
        {item && !f.internal ? <FieldDescription>Le prix et la description valent pour les prochains devis. Les devis déjà faits ne changent pas.</FieldDescription> : null}
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="p-internal">Élément interne</FieldLabel>
            <FieldDescription>Compté dans vos coûts, jamais proposé au client.</FieldDescription>
          </FieldContent>
          <Switch id="p-internal" checked={f.internal} onCheckedChange={(internal) => set({ internal })} />
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}
