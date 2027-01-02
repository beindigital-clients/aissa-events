"use client";

import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import { companyProblems, type CompanyInput } from "@shared/identity";
import { cn } from "@/lib/utils";
import { SaveBar, useDraft } from "./draft";

type Key = keyof CompanyInput;
interface Line { key: Key; label: string; hint?: string; half?: boolean; type?: string; auto?: string; mode?: "numeric" | "tel" | "email" | "url" }
const GROUPS: { title: string; lines: Line[] }[] = [
  { title: "Identité", lines: [
    { key: "companyName", label: "Nom de l'entreprise", auto: "organization" },
    { key: "ownerName", label: "Votre prénom", hint: "Il signe les messages envoyés aux clients.", half: true },
    { key: "legalForm", label: "Forme juridique", hint: "Par exemple : SARL au capital de 1 000 €.", half: true },
    { key: "siret", label: "SIRET", hint: "14 chiffres. Obligatoire sur vos factures.", half: true, mode: "numeric" },
    { key: "vatNumber", label: "Numéro de TVA", hint: "Laissez vide si vous êtes en franchise de TVA.", half: true },
  ] },
  { title: "Coordonnées", lines: [
    { key: "address", label: "Adresse", auto: "street-address" },
    { key: "postalCode", label: "Code postal", half: true, mode: "numeric", auto: "postal-code" },
    { key: "city", label: "Ville", half: true, auto: "address-level2" },
    { key: "email", label: "Adresse e-mail", hint: "Les réponses des clients y arrivent.", half: true, type: "email", mode: "email", auto: "email" },
    { key: "phone", label: "Téléphone", half: true, type: "tel", mode: "tel", auto: "tel" },
    { key: "website", label: "Site internet", type: "url", mode: "url", auto: "url" },
  ] },
  { title: "Compte bancaire", lines: [
    { key: "iban", label: "IBAN", hint: "Il figure sur vos factures pour les virements. Le hub vérifie qu'il ne contient pas d'erreur de frappe." },
    { key: "bic", label: "BIC", half: true },
  ] },
];
const KEYS = GROUPS.flatMap((g) => g.lines.map((l) => l.key));

export function Company({ s }: { s: SettingsDoc }) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, s[k]])) as unknown as CompanyInput;
  const { value, set, dirty, reset } = useDraft(saved);
  const save = useSave(api.settings.saveCompany);
  const [seen, setSeen] = useState<ReadonlySet<Key>>(new Set());
  const problems = companyProblems(value, saved);
  const submit = async () => {
    setSeen(new Set(KEYS));
    const first = KEYS.find((k) => problems[k]);
    if (first) return document.getElementById(`ent-${first}`)?.focus();
    if ((await save.run(value, "Coordonnées enregistrées.")) !== undefined) reset();
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-6">
      {GROUPS.map((g) => (
        <Section key={g.title} title={g.title} description={g.title === "Identité" ? "Repris sur vos prochains devis et factures. Ceux déjà envoyés ne changent pas." : undefined}>
          <FieldGroup className="grid gap-5 sm:grid-cols-2">
            {g.lines.map((l) => {
              const problem = seen.has(l.key) ? problems[l.key] : undefined;
              const id = `ent-${l.key}`;
              return (
                <Field key={l.key} data-invalid={!!problem || undefined} className={cn(!l.half && "sm:col-span-2")}>
                  <FieldLabel htmlFor={id}>{l.label}</FieldLabel>
                  <Input id={id} type={l.type ?? "text"} inputMode={l.mode} autoComplete={l.auto ?? "off"} maxLength={120} value={value[l.key]} aria-invalid={!!problem || undefined} aria-describedby={problem || l.hint ? `${id}-aide` : undefined} onChange={(e) => set({ ...value, [l.key]: e.target.value })} onBlur={() => setSeen(new Set([...seen, l.key]))} />
                  {problem ? <FieldError id={`${id}-aide`}>{problem}</FieldError> : l.hint ? <FieldDescription id={`${id}-aide`}>{l.hint}</FieldDescription> : null}
                </Field>
              );
            })}
          </FieldGroup>
        </Section>
      ))}
      <SaveBar dirty={dirty} pending={save.pending} onReset={() => { reset(); setSeen(new Set()); }} />
    </form>
  );
}
