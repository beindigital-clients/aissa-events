"use client";

import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { MoneyInput, Pick, QtyInput } from "@/components/kit";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { CATEGORIES } from "@shared/labels";
import { FormPanel } from "@/features/catalog/pieces";

export type Renter = { _id: Id<"vendors">; name: string; trade: string };
const NONE = "aucun";
const whole = (n: number | undefined) => n !== undefined && Number.isInteger(n);

export function StockForm({ open, onClose, item, vendors, onSaved }: { open: boolean; onClose: () => void; item: Doc<"stockItems"> | null; vendors: Renter[]; onSaved: (id: string) => void }) {
  const create = useSave(api.stock.create);
  const update = useSave(api.stock.update);
  const [tried, setTried] = useState(false);
  const [f, setF] = useState(() => ({ name: item?.name ?? "", category: item?.category ?? "Mobilier et vaisselle", owned: item?.toCount ? undefined : (item?.owned as number | undefined), broken: (item?.broken ?? 0) as number | undefined, place: item?.place ?? "", renter: (item?.rentVendorId ?? NONE) as string, rent: item?.rentCents, notes: item?.notes ?? "" }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const errors = {
    name: f.name.trim() ? null : "Donnez un nom.",
    owned: whole(f.owned) ? null : "Indiquez un nombre entier.",
    broken: !whole(f.broken ?? 0) ? "Indiquez un nombre entier." : (f.broken ?? 0) > (f.owned ?? 0) ? "Plus d'articles abîmés que possédés." : null,
  };
  const err = (k: keyof typeof errors) => (tried ? errors[k] : null);
  const save = async () => {
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    const args = { name: f.name, category: f.category, owned: f.owned!, broken: f.broken ?? 0, place: f.place, rentVendorId: f.renter === NONE ? undefined : (f.renter as Id<"vendors">), rentCents: f.rent, notes: f.notes };
    const id = item ? await update.run({ id: item._id, ...args }, "Article modifié.") : await create.run(args, "Article ajouté.");
    if (id) onSaved(id);
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void save()} title={item ? "Modifier l'article" : "Nouvel article"} submit={item ? "Enregistrer" : "Ajouter l'article"} pending={create.pending || update.pending}>
      <FieldGroup>
        <Field data-invalid={!!err("name") || undefined}>
          <FieldLabel htmlFor="s-name">Nom</FieldLabel>
          <Input id="s-name" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} aria-invalid={!!err("name")} autoComplete="off" />
          <FieldError>{err("name")}</FieldError>
        </Field>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field data-invalid={!!err("owned") || undefined}>
            <FieldLabel htmlFor="s-owned">Quantité possédée</FieldLabel>
            <QtyInput id="s-owned" qty={f.owned} onQty={(owned) => set({ owned })} aria-invalid={!!err("owned")} />
            <FieldError>{err("owned")}</FieldError>
          </Field>
          <Field data-invalid={!!err("broken") || undefined}>
            <FieldLabel htmlFor="s-broken">Dont abîmés</FieldLabel>
            <QtyInput id="s-broken" qty={f.broken} onQty={(broken) => set({ broken })} aria-invalid={!!err("broken")} />
            <FieldError>{err("broken")}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="s-cat">Catégorie</FieldLabel>
            <Pick id="s-cat" value={f.category} onChange={(category) => set({ category })} options={CATEGORIES} />
          </Field>
          <Field>
            <FieldLabel htmlFor="s-place">Rangement</FieldLabel>
            <Input id="s-place" value={f.place} onChange={(e) => set({ place: e.target.value })} maxLength={80} placeholder="Réserve A" autoComplete="off" />
          </Field>
          <Field>
            <FieldLabel htmlFor="s-renter">Loueur en cas de manque</FieldLabel>
            <Pick id="s-renter" value={f.renter} onChange={(renter) => set({ renter })} options={[{ value: NONE, label: "À choisir plus tard" }, ...(item?.rentVendorId && !vendors.some((x) => x._id === item.rentVendorId) ? [{ value: item.rentVendorId as string, label: "Loueur actuel (archivé)" }] : []), ...vendors.map((x) => ({ value: x._id as string, label: x.name }))]} />
          </Field>
          <Field>
            <FieldLabel htmlFor="s-rent">Prix de location HT</FieldLabel>
            <MoneyInput id="s-rent" cents={f.rent} onCents={(rent) => set({ rent })} />
            <FieldDescription>Pour une pièce.</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="s-notes">Notes</FieldLabel>
          <Textarea id="s-notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} maxLength={2000} />
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}
