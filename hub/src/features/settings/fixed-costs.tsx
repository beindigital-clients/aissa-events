"use client";

import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money, MoneyInput, Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import { formatCents } from "@shared/money";
import { SaveBar, useDraft } from "./draft";

export function FixedCosts({ s }: { s: SettingsDoc }) {
  const { value: rows, set, dirty, reset } = useDraft<{ label: string; monthlyCents: number | undefined }[]>(s.fixedCosts);
  const save = useSave(api.settings.saveFixedCosts);
  const [tried, setTried] = useState(false);
  const wrong = rows.some((r) => !r.label.trim() || r.monthlyCents === undefined);
  const edit = (n: number, patch: Partial<(typeof rows)[number]>) => set(rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const add = (label = "") => { set([...rows, { label, monthlyCents: undefined }]); requestAnimationFrame(() => document.getElementById(`${label ? "montant" : "charge"}-${rows.length}`)?.focus()); };
  const sum = rows.reduce((a, r) => a + (r.monthlyCents ?? 0), 0);
  const submit = async () => {
    setTried(true);
    if (wrong) return;
    if ((await save.run({ costs: rows.map((r) => ({ label: r.label, monthlyCents: r.monthlyCents! })) }, "Charges enregistrées.")) !== undefined) { reset(); setTried(false); }
  };
  const ideas = ["Loyer", "Assurance", "Énergie", "Téléphone et internet"].filter((x) => !rows.some((r) => r.label.toLowerCase().includes(x.toLowerCase().slice(0, 6))));
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-3">
      <Section title="Charges fixes" description={`Ce que vous payez chaque mois, avec ou sans événement. ${s.vatMode === "franchise" ? "Indiquez le montant payé." : "Indiquez les montants hors taxes."}`} flush>
        {rows.length ? (
          <ul className="divide-y border-t">
            {rows.map((r, n) => (
              <li key={n} className="flex items-center gap-2 px-5 py-3 max-sm:flex-wrap">
                <Input id={`charge-${n}`} aria-label={`Nom de la charge ${n + 1}`} value={r.label} maxLength={80} aria-invalid={(tried && !r.label.trim()) || undefined} onChange={(e) => edit(n, { label: e.target.value })} className="min-w-0 flex-1 max-sm:basis-full" />
                <MoneyInput id={`montant-${n}`} className="w-36 max-sm:flex-1" aria-label={`Montant par mois : ${r.label || `charge ${n + 1}`}`} cents={r.monthlyCents} aria-invalid={(tried && r.monthlyCents === undefined) || undefined} onCents={(c) => edit(n, { monthlyCents: c })} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Retirer : ${r.label || `charge ${n + 1}`}`} onClick={() => set(rows.filter((_, i) => i !== n))}><Trash2Icon /></Button>
              </li>
            ))}
            <li className="flex flex-wrap justify-between gap-x-4 px-5 py-3 font-semibold"><span>Total par mois</span><span><Money cents={sum} /><span className="font-normal text-muted-foreground">, soit {formatCents(sum * 12)} par an</span></span></li>
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2 border-t px-5 py-3">
          <Button type="button" variant="outline" onClick={() => add()}><PlusIcon data-icon="inline-start" />Ajouter une charge</Button>
          {ideas.map((x) => <Button key={x} type="button" variant="ghost" aria-label={`Ajouter : ${x}`} onClick={() => add(x)}><PlusIcon data-icon="inline-start" />{x}</Button>)}
        </div>
      </Section>
      {tried && wrong ? <p role="alert" className="text-destructive">Donnez un nom et un montant à chaque charge.</p> : null}
      <p className="text-muted-foreground">Elles comptent dans vos sorties chaque mois depuis votre premier mouvement d&apos;argent. Un changement s&apos;applique aussi aux mois passés.</p>
      <SaveBar dirty={dirty} pending={save.pending} onReset={() => { reset(); setTried(false); }} />
    </form>
  );
}
