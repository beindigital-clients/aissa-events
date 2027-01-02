"use client";

import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Choice, MoneyInput, Pick, QtyInput, Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import { formatCents } from "@shared/money";
import { SaveBar, useDraft } from "./draft";

const NUMBERS = [
  { key: "depositPct", label: "Acompte à la signature", unit: "%", min: 0, max: 100 },
  { key: "balanceDays", label: "Solde à régler avant l'événement", unit: "jours", min: 0, max: 180 },
  { key: "quoteValidityDays", label: "Validité d'un devis", unit: "jours", min: 1, max: 365 },
  { key: "capacity", label: "Capacité de l'Espace Events", unit: "personnes", min: 1, max: 5000 },
] as const;
const MONEY = [
  { key: "cautionCents", label: "Caution demandée", hint: "0 si vous n'en demandez pas." },
  { key: "extraHourCents", label: "Heure supplémentaire, TTC", hint: "Repris dans le contrat." },
] as const;
type Values = Record<(typeof NUMBERS)[number]["key"] | (typeof MONEY)[number]["key"], number | undefined> & { vatMode: SettingsDoc["vatMode"]; vatRateBp: number };
const EXAMPLE = 400_000;

export function Terms({ s }: { s: SettingsDoc }) {
  const saved: Values = { depositPct: s.depositPct, balanceDays: s.balanceDays, quoteValidityDays: s.quoteValidityDays, capacity: s.capacity, cautionCents: s.cautionCents, extraHourCents: s.extraHourCents, vatMode: s.vatMode, vatRateBp: s.vatRateBp };
  const { value: v, set, dirty, reset } = useDraft(saved);
  const save = useSave(api.settings.saveTerms);
  const [tried, setTried] = useState(false);
  const wrong = (key: keyof Values): string | null => {
    const n = NUMBERS.find((x) => x.key === key);
    const given = v[key] as number | undefined;
    if (given === undefined) return n ? "Indiquez un nombre." : "Indiquez un montant, ou 0.";
    return n && (!Number.isInteger(given) || given < n.min || given > n.max) ? `Un nombre entier entre ${n.min} et ${n.max}.` : null;
  };
  const submit = async () => {
    setTried(true);
    const first = [...NUMBERS, ...MONEY].find((x) => wrong(x.key));
    if (first) return document.getElementById(`dev-${first.key}`)?.focus();
    if ((await save.run(v as SettingsDoc, "Conditions enregistrées pour les prochains devis.")) !== undefined) reset();
  };
  const field = (x: { key: (typeof NUMBERS)[number]["key"] | (typeof MONEY)[number]["key"]; label: string; unit?: string; hint?: string }) => {
    const problem = tried || v[x.key] !== undefined ? wrong(x.key) : null;
    const id = `dev-${x.key}`;
    const common = { id, "aria-invalid": !!problem || undefined, "aria-describedby": problem || x.hint ? `${id}-aide` : undefined } as const;
    return (
      <Field key={x.key} data-invalid={!!problem || undefined}>
        <FieldLabel htmlFor={id}>{x.label}</FieldLabel>
        {x.unit ? <QtyInput {...common} unit={x.unit} qty={v[x.key]} onQty={(n) => set({ ...v, [x.key]: n })} /> : <MoneyInput {...common} cents={v[x.key]} onCents={(n) => set({ ...v, [x.key]: n })} />}
        {problem ? <FieldError id={`${id}-aide`}>{problem}</FieldError> : x.hint ? <FieldDescription id={`${id}-aide`}>{x.hint}</FieldDescription> : null}
      </Field>
    );
  };
  const deposit = Math.round((EXAMPLE * (v.depositPct ?? 0)) / 100);
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-6">
      <Section title="Conditions de vente" description="Proposées sur chaque nouveau devis, où vous pouvez encore les ajuster.">
        <FieldGroup className="grid gap-5 sm:grid-cols-2">{NUMBERS.map(field)}{MONEY.map(field)}</FieldGroup>
        <p className="mt-5 border-t pt-4 text-muted-foreground">
          Exemple pour un devis de {formatCents(EXAMPLE)} : {deposit ? `${formatCents(deposit)} à la signature` : "rien à la signature"}{EXAMPLE - deposit ? `, puis ${formatCents(EXAMPLE - deposit)} ${v.balanceDays ? `${v.balanceDays} jours avant l'événement` : "le jour de l'événement"}` : ""}.
        </p>
      </Section>
      <Section title="TVA" description="En cas de doute, demandez à votre comptable.">
        <FieldGroup>
          <Field>
            <FieldLabel asChild><span>Votre régime</span></FieldLabel>
            <Choice label="Votre régime de TVA" value={v.vatMode} onChange={(vatMode) => set({ ...v, vatMode })} options={[{ value: "assujetti", label: "Avec TVA" }, { value: "franchise", label: "En franchise" }]} />
            <FieldDescription>{v.vatMode === "franchise" ? "Vos devis et factures portent la mention « TVA non applicable, art. 293 B du CGI ». Vos prix restent les mêmes pour le client." : "Vos prix sont saisis TTC. Le hub calcule la part de TVA sur chaque devis et facture."}</FieldDescription>
          </Field>
          {v.vatMode === "assujetti" ? (
            <Field className="sm:max-w-60">
              <FieldLabel htmlFor="dev-taux">Taux</FieldLabel>
              <Pick id="dev-taux" value={String(v.vatRateBp)} onChange={(r) => set({ ...v, vatRateBp: Number(r) })} options={[{ value: "2000", label: "20 %" }, { value: "1000", label: "10 %" }, { value: "550", label: "5,5 %" }]} />
            </Field>
          ) : null}
        </FieldGroup>
      </Section>
      <SaveBar dirty={dirty} pending={save.pending} onReset={() => { reset(); setTried(false); }} />
    </form>
  );
}
