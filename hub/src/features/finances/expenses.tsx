"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { PaperclipIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ActionButton, DayInput, FileButton, Money, MoneyInput, Panel, Pick, Rows, Section } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { FormPanel, useFile } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { capital, isDay, monthOf, shortDay } from "@shared/dates";
import { inPeriod, periodLabel, type Period } from "@shared/finances";
import { EXPENSE_CATEGORIES } from "@shared/labels";
import type { Overview } from "./screen";

type Category = (typeof EXPENSE_CATEGORIES)[number];

export function Expenses({ rows, period, day, franchise }: { rows: Overview["expenses"]; period: Period; day: string; franchise: boolean }) {
  const at = useAddress();
  const id = at.get("depense");
  const close = () => at.replace({ depense: null, nouveau: null });
  return (
    <Section title="Dépenses" description={rows.length ? undefined : `Aucune dépense ${periodLabel(period)}. Notez ici ce que vous payez sans passer commande : fournitures, essence, réparation.`} action={<Button variant="outline" onClick={() => at.push({ nouveau: "1" })}><PlusIcon data-icon="inline-start" />Ajouter une dépense</Button>} flush>
      {rows.length ? (
        <ul className="divide-y border-t">
          {rows.map((e) => (
            <li key={e._id}>
              <button type="button" onClick={() => at.push({ depense: e._id })} className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium"><span className="min-w-0 break-words">{e.label}</span>{e.hasFile ? <PaperclipIcon aria-label="Avec justificatif" className="size-4 shrink-0 text-muted-foreground" /> : null}</span>
                  <span className="block text-muted-foreground">{capital(shortDay(e.on, day))}, {e.category.toLowerCase()}{e.event ? `, ${e.event}` : ""}</span>
                </span>
                <Money cents={e.cents} className="font-medium" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {at.get("nouveau") === "1" ? <ExpenseForm key="nouveau" initial={null} day={day} franchise={franchise} onClose={close} /> : id ? <Existing key={id} id={id} day={day} franchise={franchise} onClose={close} /> : null}
    </Section>
  );
}

function Existing({ id, ...rest }: { id: string; day: string; franchise: boolean; onClose: () => void }) {
  const e = useQuery(api.finances.expense, { id });
  // supprimée pendant que le panneau est ouvert, ou lien ancien
  if (!e) return <Panel open onClose={rest.onClose} title="Dépense">{e === null ? <p className="text-muted-foreground">Cette dépense a été supprimée.</p> : <Rows n={4} className="p-0" />}</Panel>;
  return <ExpenseForm initial={e} {...rest} />;
}

type Stored = NonNullable<ReturnType<typeof useQuery<typeof api.finances.expense>>>;
function ExpenseForm({ initial, day, franchise, onClose }: { initial: Stored | null; day: string; franchise: boolean; onClose: () => void }) {
  const at = useAddress();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [cents, setCents] = useState<number | undefined>(initial?.cents);
  const [category, setCategory] = useState<Category>((initial?.category as Category) ?? "Fournitures");
  const [on, setOn] = useState(initial?.on ?? day);
  const [file, setFile] = useState<{ id: Id<"files">; name: string; url: string | null } | null>(initial?.file ? { id: initial.file._id, name: initial.file.name, url: initial.file.url } : null);
  const [tried, setTried] = useState(false);
  const save = useSave(api.finances.saveExpense);
  const remove = useSave(api.finances.removeExpense);
  const keep = useSave(api.files.save);
  const { upload, pending } = useFile();
  const errors = { label: label.trim() ? "" : "Indiquez ce que vous avez payé.", cents: cents && cents > 0 ? "" : "Indiquez le montant.", on: !isDay(on) ? "Indiquez la date." : on > day ? "Cette date est dans le futur." : "" };
  const show = (k: keyof typeof errors) => (tried ? errors[k] : "");
  const busy = save.pending || remove.pending || pending || keep.pending;
  const submit = async () => {
    setTried(true);
    if (Object.values(errors).some(Boolean) || busy) return;
    const ok = await save.run({ id: initial?._id, label, cents: cents!, category, on, fileId: file?.id }, initial ? "Dépense modifiée." : "Dépense ajoutée.");
    if (ok === undefined) return;
    onClose();
    // une dépense d'un autre mois serait invisible : on montre le mois où elle se trouve
    const period = at.get("periode") ?? monthOf(day);
    if (!inPeriod(on, period)) at.push({ periode: monthOf(on) === monthOf(day) ? null : monthOf(on) });
  };
  const attach = async (f: File) => {
    const sent = await upload(f);
    const id = sent ? await keep.run(sent) : undefined;
    if (sent && id) setFile({ id, name: sent.name, url: null });
  };
  return (
    <FormPanel
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      title={initial ? "Modifier la dépense" : "Nouvelle dépense"}
      description={initial?.event ? `Comptée dans la marge de « ${initial.event.name} ».` : undefined}
      submit={initial ? "Enregistrer" : "Ajouter la dépense"}
      pending={busy}
      aside={initial ? <ActionButton variant="ghost" icon={Trash2Icon} pending={remove.pending} disabled={busy} className="mr-auto" onClick={() => void remove.run({ id: initial._id }, "Dépense supprimée.").then((r) => r !== undefined && onClose())}>Supprimer</ActionButton> : undefined}
    >
        <FieldGroup>
          <Field data-invalid={!!show("label") || undefined}>
            <FieldLabel htmlFor="dep-label">Ce que vous avez payé</FieldLabel>
            <Input id="dep-label" autoFocus={!initial} value={label} maxLength={120} placeholder="Nappes de rechange" onChange={(e) => setLabel(e.target.value)} aria-invalid={!!show("label") || undefined} />
            {show("label") ? <FieldError>{show("label")}</FieldError> : null}
          </Field>
          <Field data-invalid={!!show("cents") || undefined}>
            <FieldLabel htmlFor="dep-cents">{franchise ? "Montant payé" : "Montant hors taxes"}</FieldLabel>
            <MoneyInput id="dep-cents" cents={cents} onCents={setCents} aria-invalid={!!show("cents") || undefined} />
            {show("cents") ? <FieldError>{show("cents")}</FieldError> : franchise ? <FieldDescription>Le total du ticket, puisque vous ne récupérez pas la TVA.</FieldDescription> : <FieldDescription>Le montant HT du ticket ou de la facture.</FieldDescription>}
          </Field>
          <Field>
            <FieldLabel htmlFor="dep-cat">Catégorie</FieldLabel>
            <Pick id="dep-cat" value={category} onChange={setCategory} options={EXPENSE_CATEGORIES} />
          </Field>
          <Field data-invalid={!!show("on") || undefined}>
            <FieldLabel htmlFor="dep-on">Date du paiement</FieldLabel>
            <DayInput id="dep-on" day={on} max={day} onDay={setOn} aria-invalid={!!show("on") || undefined} />
            {show("on") ? <FieldError>{show("on")}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel asChild><span>Justificatif</span></FieldLabel>
            {file ? (
              <div className="flex flex-wrap items-center gap-2">
                <PaperclipIcon aria-hidden className="size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{file.url ? <a href={file.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{file.name}</a> : file.name}</span>
                <Button type="button" variant="ghost" onClick={() => setFile(null)}>Retirer</Button>
              </div>
            ) : <FileButton pending={pending || keep.pending} onFile={(f) => void attach(f)} className="w-fit!">Ajouter une photo ou un PDF</FileButton>}
          </Field>
        </FieldGroup>
    </FormPanel>
  );
}
