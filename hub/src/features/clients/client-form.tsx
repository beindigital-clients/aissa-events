"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice } from "@/components/kit";
import { isEmail, phoneKey } from "@shared/contact";

export type ClientDraft = { name: string; kind: "particulier" | "entreprise"; contactName: string; email: string; phone: string; address: string; siret: string; notes: string };
export const EMPTY_CLIENT: ClientDraft = { name: "", kind: "particulier", contactName: "", email: "", phone: "", address: "", siret: "", notes: "" };
export const draftOf = (c: Doc<"clients">): ClientDraft => ({ name: c.name, kind: c.kind, contactName: c.contactName ?? "", email: c.email ?? "", phone: c.phone ?? "", address: c.address ?? "", siret: c.siret ?? "", notes: c.notes ?? "" });

export type Errors<T> = Partial<Record<keyof T, string>>;
export function contactErrors(d: { email: string; phone: string }): Errors<{ email: string; phone: string }> {
  return {
    ...(d.email.trim() && !isEmail(d.email.trim()) ? { email: "L'adresse n'est pas complète. Exemple : nadia@exemple.fr" } : {}),
    ...(d.phone.trim() && !phoneKey(d.phone) ? { phone: "Le numéro n'est pas complet." } : {}),
  };
}
export const clientErrors = (d: ClientDraft): Errors<ClientDraft> => ({ ...(d.name.trim() ? {} : { name: "Indiquez le nom." }), ...contactErrors(d) });

/** La valeur, une fois que la personne a cessé d'écrire. */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, set] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const timer = setTimeout(() => set(JSON.parse(key) as T), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return settled;
}

/** Un client qui existe déjà avec ces coordonnées, cherché pendant la saisie. */
export function useSimilar(d: Pick<ClientDraft, "name" | "email" | "phone">, except?: Id<"clients">, off = false) {
  const asked = useSettled({ name: d.name.trim(), email: d.email.trim(), phone: d.phone.trim() });
  return useQuery(api.clients.similar, !off && (asked.name || asked.email || asked.phone) ? { ...asked, except } : "skip") ?? null;
}
const WHY = { email: "a la même adresse e-mail", phone: "a le même numéro de téléphone", name: "porte le même nom" } as const;

export function SimilarClient({ found, onUse }: { found: NonNullable<ReturnType<typeof useSimilar>>; onUse?: (id: Id<"clients">) => void }) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>Ce client existe peut-être déjà</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <span>{found.name}{found.archived ? " (archivé)" : ""} {WHY[found.why]}.</span>
        {onUse ? <Button type="button" variant="outline" onClick={() => onUse(found._id)}>Choisir {found.name}</Button> : <Button asChild variant="outline"><Link href={`/clients?fiche=${found._id}`}>Ouvrir sa fiche</Link></Button>}
      </AlertDescription>
    </Alert>
  );
}

/** Champs d'un client. `quick` : seulement l'essentiel, pour une création sans quitter le formulaire en cours. */
export function ClientFields({ draft: d, onChange, errors, prefix, quick, focus }: { draft: ClientDraft; onChange: (patch: Partial<ClientDraft>) => void; errors: Errors<ClientDraft>; prefix: string; quick?: boolean; focus?: boolean }) {
  const pro = d.kind === "entreprise";
  const text = (key: Exclude<keyof ClientDraft, "kind" | "notes">, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <Field data-invalid={errors[key] ? true : undefined}>
      <FieldLabel htmlFor={`${prefix}-${key}`}>{label}</FieldLabel>
      <Input id={`${prefix}-${key}`} value={d[key]} onChange={(e) => onChange({ [key]: e.target.value })} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] ? `${prefix}-${key}-err` : undefined} autoComplete="off" {...props} />
      {errors[key] ? <FieldError id={`${prefix}-${key}-err`}>{errors[key]}</FieldError> : null}
    </Field>
  );
  return (
    <FieldGroup>
      <Choice label="Type de client" value={d.kind} onChange={(kind) => onChange({ kind })} options={[{ value: "particulier", label: "Particulier" }, { value: "entreprise", label: "Entreprise" }]} />
      {text("name", pro ? "Nom de l'entreprise" : "Nom", { autoFocus: focus, maxLength: 120 })}
      {pro ? text("contactName", "Personne à contacter", { maxLength: 120 }) : null}
      {text("phone", "Téléphone", { type: "tel", inputMode: "tel", maxLength: 40 })}
      {text("email", "Adresse e-mail", { type: "email", inputMode: "email", maxLength: 160 })}
      {quick ? null : (
        <>
          {text("address", "Adresse postale", { maxLength: 300, placeholder: "Reprise sur les factures" })}
          {pro ? text("siret", "Numéro SIRET", { inputMode: "numeric", maxLength: 30 }) : null}
          <Field>
            <FieldLabel htmlFor={`${prefix}-notes`}>Notes</FieldLabel>
            <Textarea id={`${prefix}-notes`} value={d.notes} onChange={(e) => onChange({ notes: e.target.value })} maxLength={5000} rows={4} />
          </Field>
        </>
      )}
    </FieldGroup>
  );
}
