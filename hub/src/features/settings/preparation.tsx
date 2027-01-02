"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Choice, Confirm, Pick, QtyInput, Section, TimeInput } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { useSave } from "@/lib/save";
import { isTime } from "@shared/dates";
import { SaveBar, useDraft } from "./draft";

type Step = SettingsDoc["checklist"][number];
type Moment = SettingsDoc["run"][number];
/** Ces étapes se cochent toutes seules quand la facture est payée ou les invités confirmés. */
const AUTO: Record<string, string> = { acompte: "Se coche au paiement de l'acompte", solde: "Se coche au paiement du solde", invites: "Se coche quand le nombre est confirmé" };

export function Preparation({ s }: { s: SettingsDoc }) {
  const at = useAddress();
  const run = at.get("modele") === "jour";
  return (
    <>
      <Choice label="Modèle" value={run ? "jour" : "etapes"} onChange={(v) => at.push({ modele: v === "jour" ? v : null })} options={[{ value: "etapes", label: "Préparation" }, { value: "jour", label: "Jour J" }]} className="w-fit" />
      {run ? <Run saved={s.run} /> : <Checklist saved={s.checklist} />}
    </>
  );
}

const move = <T,>(rows: T[], from: number, by: number): T[] => {
  const next = [...rows];
  next.splice(from + by, 0, ...next.splice(from, 1));
  return next;
};
function Tools({ n, size, name, onMove, onRemove }: { n: number; size: number; name: string; onMove: (by: number) => void; onRemove: () => void }) {
  return (
    <div className="flex shrink-0 items-center">
      <Button type="button" variant="ghost" size="icon" disabled={n === 0} aria-label={`Monter : ${name}`} onClick={() => onMove(-1)}><ArrowUpIcon /></Button>
      <Button type="button" variant="ghost" size="icon" disabled={n === size - 1} aria-label={`Descendre : ${name}`} onClick={() => onMove(1)}><ArrowDownIcon /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label={`Retirer : ${name}`} onClick={onRemove}><Trash2Icon /></Button>
    </div>
  );
}
function Reset({ what, onDone }: { what: "checklist" | "run"; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const save = useSave(api.settings.resetPreparation);
  return (
    <>
      <Button type="button" variant="ghost" disabled={save.pending} onClick={() => setAsking(true)}>Revenir au modèle d&apos;origine</Button>
      <Confirm open={asking} onOpenChange={setAsking} title="Revenir au modèle d'origine ?" text="Vos changements sur ce modèle seront remplacés. Les événements déjà créés ne changent pas." confirm="Remplacer le modèle" danger onConfirm={() => void save.run({ what }, "Modèle d'origine rétabli.").then((r) => r !== undefined && onDone())} />
    </>
  );
}
const focusLast = (prefix: string, n: number) => requestAnimationFrame(() => document.getElementById(`${prefix}-${n}`)?.focus());

const WHEN = [{ value: "avant", label: "jours avant" }, { value: "apres", label: "jours après" }] as const;
function Checklist({ saved }: { saved: Step[] }) {
  const { value: rows, set, dirty, reset } = useDraft<(Omit<Step, "offsetDays"> & { offsetDays: number | undefined; after?: boolean })[]>(saved);
  const save = useSave(api.settings.saveChecklist);
  const [tried, setTried] = useState(false);
  const bad = (d: number | undefined): boolean => d === undefined || !Number.isInteger(d) || d < -730 || d > 365;
  const edit = (n: number, patch: Partial<(typeof rows)[number]>) => set(rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const submit = async () => {
    setTried(true);
    if (rows.some((r) => !r.label.trim() || bad(r.offsetDays))) return;
    if ((await save.run({ steps: rows.map((r) => ({ key: r.key, label: r.label, who: r.who, offsetDays: r.offsetDays! })) }, "Étapes enregistrées pour les prochains événements.")) !== undefined) { reset(); setTried(false); }
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-3">
      <Section title="Étapes de préparation" description="Chaque nouvel événement part de cette liste. Les dates se calculent d'après son jour." flush>
        <ol className="divide-y border-t">
          {rows.map((r, n) => {
            const name = r.label || `étape ${n + 1}`;
            const after = r.after ?? (r.offsetDays ?? -1) > 0;
            return (
              <li key={r.key} className="flex items-start gap-x-3 gap-y-2 px-5 py-3 max-sm:flex-col">
                <div className="grid w-full min-w-0 flex-1 gap-2 sm:grid-cols-[auto_minmax(0,1fr)]">
                  <Input id={`etape-${n}`} aria-label={`Nom de l'étape ${n + 1}`} value={r.label} maxLength={120} aria-invalid={(tried && !r.label.trim()) || undefined} onChange={(e) => edit(n, { label: e.target.value })} className="sm:col-span-2" />
                  <div className="flex gap-2">
                    <QtyInput className="w-20" aria-label={`Nombre de jours : ${name}`} qty={r.offsetDays === undefined ? undefined : Math.abs(r.offsetDays)} aria-invalid={(r.offsetDays !== undefined || tried) && bad(r.offsetDays) ? true : undefined} onQty={(q) => edit(n, { offsetDays: q === undefined ? undefined : after ? q : -q || 0, after })} />
                    <Pick className="min-w-0 flex-1 sm:w-40" label={`Avant ou après l'événement : ${name}`} value={after ? "apres" : "avant"} onChange={(v: "avant" | "apres") => edit(n, { after: v === "apres", offsetDays: r.offsetDays === undefined ? undefined : Math.abs(r.offsetDays) * (v === "apres" ? 1 : -1) || 0 })} options={WHEN} />
                  </div>
                  <Input aria-label={`Qui s'en charge : ${name}`} value={r.who} maxLength={60} placeholder="Qui" onChange={(e) => edit(n, { who: e.target.value })} />
                  {AUTO[r.key] ? <p className="text-muted-foreground sm:col-span-2">{AUTO[r.key]}</p> : null}
                </div>
                <Tools n={n} size={rows.length} name={name} onMove={(by) => set(move(rows, n, by))} onRemove={() => set(rows.filter((_, i) => i !== n))} />
              </li>
            );
          })}
        </ol>
        <div className="border-t px-5 py-3"><Button type="button" variant="outline" disabled={rows.length >= 60} onClick={() => { set([...rows, { key: `etape-${Date.now().toString(36)}`, label: "", offsetDays: -7, who: "Aïssa" }]); focusLast("etape", rows.length); }}><PlusIcon data-icon="inline-start" />Ajouter une étape</Button></div>
      </Section>
      {tried && rows.some((r) => !r.label.trim() || bad(r.offsetDays)) ? <p role="alert" className="text-destructive">Donnez un nom et un nombre de jours à chaque étape.</p> : null}
      <SaveBar dirty={dirty} pending={save.pending} onReset={() => { reset(); setTried(false); }}><Reset what="checklist" onDone={reset} /></SaveBar>
    </form>
  );
}

function Run({ saved }: { saved: Moment[] }) {
  const { value: rows, set, dirty, reset } = useDraft(saved);
  const save = useSave(api.settings.saveRun);
  const [tried, setTried] = useState(false);
  const edit = (n: number, patch: Partial<Moment>) => set(rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const wrong = rows.some((r) => !r.label.trim() || !isTime(r.time));
  const submit = async () => {
    setTried(true);
    if (wrong) return;
    if ((await save.run({ steps: rows }, "Déroulé enregistré pour les prochains événements.")) !== undefined) { reset(); setTried(false); }
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-3">
      <Section title="Déroulé du jour J" description="Chaque nouvel événement part de ces horaires, à ajuster ensuite dans son dossier." flush>
        <ol className="divide-y border-t">
          {rows.map((r, n) => {
            const name = r.label || `moment ${n + 1}`;
            return (
              <li key={n} className="flex items-start gap-x-3 gap-y-2 px-5 py-3 max-sm:flex-col">
                <div className="grid w-full min-w-0 flex-1 grid-cols-[8.5rem_minmax(0,1fr)] gap-2">
                  <TimeInput aria-label={`Heure : ${name}`} time={r.time} aria-invalid={(tried && !isTime(r.time)) || undefined} onTime={(time) => edit(n, { time })} />
                  <Input id={`moment-${n}`} aria-label={`Nom du moment ${n + 1}`} value={r.label} maxLength={120} aria-invalid={(tried && !r.label.trim()) || undefined} onChange={(e) => edit(n, { label: e.target.value })} />
                  <label className="flex min-h-10 items-center gap-2"><Checkbox checked={r.key} onCheckedChange={(c) => edit(n, { key: c === true })} aria-label={`Moment clé : ${name}`} />Moment clé</label>
                  <Input aria-label={`Qui s'en charge : ${name}`} value={r.who} maxLength={60} placeholder="Qui" onChange={(e) => edit(n, { who: e.target.value })} />
                </div>
                <Tools n={n} size={rows.length} name={name} onMove={(by) => set(move(rows, n, by))} onRemove={() => set(rows.filter((_, i) => i !== n))} />
              </li>
            );
          })}
        </ol>
        <div className="border-t px-5 py-3"><Button type="button" variant="outline" disabled={rows.length >= 60} onClick={() => { set([...rows, { time: rows.at(-1)?.time ?? "19:00", label: "", who: "Aïssa", key: false }]); focusLast("moment", rows.length); }}><PlusIcon data-icon="inline-start" />Ajouter un moment</Button></div>
      </Section>
      {tried && wrong ? <p role="alert" className="text-destructive">Donnez une heure et un nom à chaque moment.</p> : null}
      <SaveBar dirty={dirty} pending={save.pending} onReset={() => { reset(); setTried(false); }}><Reset what="run" onDone={reset} /></SaveBar>
    </form>
  );
}
