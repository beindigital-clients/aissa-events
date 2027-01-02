"use client";

import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Pick, QtyInput } from "@/components/kit";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { isEmail } from "@shared/contact";
import { TRADES } from "@shared/labels";
import { FormPanel } from "@/features/catalog/pieces";

const TEXTS = ["name", "contactName", "email", "phone", "city", "address", "siret", "depositTerms", "payTerms", "leadTime"] as const;
type Key = (typeof TEXTS)[number];

export function VendorForm({ open, onClose, vendor, onSaved }: { open: boolean; onClose: () => void; vendor?: Doc<"vendors">; onSaved: (id: string) => void }) {
  const create = useSave(api.vendors.create);
  const update = useSave(api.vendors.update);
  const [tried, setTried] = useState(false);
  const [f, setF] = useState(() => Object.fromEntries(TEXTS.map((k) => [k, vendor?.[k] ?? ""])) as Record<Key, string>);
  const [trade, setTrade] = useState(vendor?.trade ?? "");
  const [rating, setRating] = useState(vendor?.rating);
  const [notes, setNotes] = useState(vendor?.notes ?? "");
  const errors: Partial<Record<Key | "trade" | "rating", string>> = {
    ...(f.name.trim() ? {} : { name: "Donnez un nom." }),
    ...(trade ? {} : { trade: "Choisissez un métier." }),
    ...(f.email.trim() && !isEmail(f.email.trim()) ? { email: "Cette adresse n'est pas complète." } : {}),
    ...(rating !== undefined && rating > 5 ? { rating: "La note va de 0 à 5." } : {}),
  };
  const err = (k: keyof typeof errors) => (tried ? errors[k] : undefined);
  const input = (k: Key, label: string, more: React.ComponentProps<typeof Input> = {}) => (
    <Field data-invalid={!!err(k) || undefined}>
      <FieldLabel htmlFor={`v-${k}`}>{label}</FieldLabel>
      <Input id={`v-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} aria-invalid={!!err(k)} autoComplete="off" maxLength={120} {...more} />
      <FieldError>{err(k)}</FieldError>
    </Field>
  );
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    const args = { ...f, trade, rating, notes };
    const id = vendor ? await update.run({ id: vendor._id, ...args }, "Fiche enregistrée.") : await create.run(args, `${f.name.trim()} est dans votre carnet.`);
    if (id) onSaved(id);
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void save()} title={vendor ? "Modifier le prestataire" : "Nouveau prestataire"} submit={vendor ? "Enregistrer" : "Ajouter au carnet"} pending={create.pending || update.pending}>
      <FieldGroup>
        {input("name", "Nom de l'entreprise")}
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field data-invalid={!!err("trade") || undefined}>
            <FieldLabel htmlFor="v-trade">Métier</FieldLabel>
            <Pick id="v-trade" value={trade || undefined} onChange={setTrade} options={TRADES} invalid={!!err("trade")} />
            <FieldError>{err("trade")}</FieldError>
          </Field>
          {input("contactName", "Personne à contacter")}
          {input("phone", "Téléphone", { type: "tel", maxLength: 30 })}
          {input("email", "Adresse e-mail", { type: "email", maxLength: 160 })}
          {input("city", "Ville")}
          {input("siret", "SIRET", { maxLength: 20 })}
        </div>
        {input("address", "Adresse", { maxLength: 200 })}
      </FieldGroup>
      <FieldSet>
        <FieldLegend>Conditions</FieldLegend>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          {input("depositTerms", "Acompte", { placeholder: "30 % à la commande" })}
          {input("payTerms", "Délai de paiement", { placeholder: "30 jours" })}
          {input("leadTime", "Délai de commande", { placeholder: "10 jours avant" })}
          <Field data-invalid={!!err("rating") || undefined}>
            <FieldLabel htmlFor="v-rating">Votre note</FieldLabel>
            <QtyInput id="v-rating" qty={rating} onQty={setRating} unit="sur 5" aria-invalid={!!err("rating")} />
            <FieldError>{err("rating")}</FieldError>
          </Field>
        </div>
        <FieldDescription>Le délai de paiement sert à proposer l&apos;échéance de ses factures.</FieldDescription>
      </FieldSet>
      <Field>
        <FieldLabel htmlFor="v-notes">Notes</FieldLabel>
        <Textarea id="v-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={2000} />
      </Field>
    </FormPanel>
  );
}
