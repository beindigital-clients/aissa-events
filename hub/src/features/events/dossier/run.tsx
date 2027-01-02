"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, PrinterIcon, StarIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton, EmptyState, Section, TimeInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormPanel } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { telHref } from "@shared/contact";
import { capital, frenchTime, isTime, longDay } from "@shared/dates";
import { useDossier, type Dossier } from "./shared";

type Step = Dossier["run"][number];
interface Person { key: string; role: string; name: string; phone?: string }
function peopleOf(d: Dossier): Person[] {
  const vendors = new Map(d.orders.filter((o) => o.status !== "annulee").map((o) => [o.vendorId as string, { key: o.vendorId as string, role: o.trade || "Prestataire", name: o.contact && o.contact !== o.vendor ? `${o.vendor} (${o.contact})` : o.vendor, phone: o.phone }]));
  const c = d.client;
  return [...(c ? [{ key: "client", role: "Client", name: c.contactName && c.contactName !== c.name ? `${c.name} (${c.contactName})` : c.name, phone: c.phone }] : []), ...vendors.values()];
}

export function RunTab() {
  const { d, closed } = useDossier();
  const move = useSave(api.dossier.moveRunStep);
  const [edit, setEdit] = useState<Step | "new" | null>(null);
  const [sorting, setSorting] = useState(false);
  const people = peopleOf(d);
  const icon = "size-10";
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Section
        title="Déroulé"
        description={d.event.startTime && d.event.endTime ? `De ${frenchTime(d.event.startTime)} à ${frenchTime(d.event.endTime)}` : undefined}
        action={
          <div className="flex flex-wrap gap-2">
            {d.run.length ? <Button variant="outline" onClick={() => window.print()}><PrinterIcon data-icon="inline-start" />Imprimer</Button> : null}
            {closed || d.run.length < 2 ? null : <Button variant="outline" aria-pressed={sorting} onClick={() => setSorting(!sorting)}>{sorting ? "Terminé" : <><ArrowUpDownIcon data-icon="inline-start" />Changer l&apos;ordre</>}</Button>}
            {closed || sorting ? null : <Button onClick={() => setEdit("new")}><PlusIcon data-icon="inline-start" />Ajouter</Button>}
          </div>
        }
        flush
      >
        {d.run.length ? (
          <ol className="divide-y border-t">
            {d.run.map((s, i) => (
              <li key={s._id} className={cn("grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-2.5 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]", s.key && "bg-accent/40")}>
                <span className="tnum font-semibold whitespace-nowrap">{frenchTime(s.time)}</span>
                <span className="min-w-0 py-1"><span className={cn("flex items-start gap-2 break-words", s.key && "font-semibold")}>{s.key ? <StarIcon aria-label="Moment clé" className="mt-0.5 size-4 shrink-0 fill-current text-primary" /> : null}<span className="min-w-0">{s.label}</span></span>{s.who ? <span className="block text-muted-foreground">{s.who}</span> : null}</span>
                {closed ? null : sorting ? (
                  <span className="flex gap-1">
                    <Button variant="outline" size="icon" className={icon} aria-label={`Monter : ${s.label}`} disabled={i === 0} onClick={() => void move.run({ id: s._id, by: -1 })}><ArrowUpIcon /></Button>
                    <Button variant="outline" size="icon" className={icon} aria-label={`Descendre : ${s.label}`} disabled={i === d.run.length - 1} onClick={() => void move.run({ id: s._id, by: 1 })}><ArrowDownIcon /></Button>
                  </span>
                ) : <Button variant="ghost" size="icon" className={icon} aria-label={`Modifier : ${s.label}`} onClick={() => setEdit(s)}><PencilIcon /></Button>}
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState icon={PlusIcon} title="Aucune étape" text={d.event.status === "option" ? "Le déroulé type s'ajoute à la signature du devis." : "Notez l'arrivée des équipes, le repas, les temps forts et la fermeture."} action={closed ? undefined : <Button onClick={() => setEdit("new")}>Ajouter une étape</Button>} />
        )}
      </Section>
      <Section title="Contacts du jour" flush>
        <ul className="divide-y border-t">
          {people.map((p) => (
            <li key={p.key} className="px-5 py-3">
              <p className="text-muted-foreground">{p.role}</p>
              <p className="font-medium break-words">{p.name}</p>
              {p.phone ? <a href={telHref(p.phone)} className="tnum -ml-1 inline-flex min-h-10 items-center rounded-md px-1 font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{p.phone}</a> : <p className="text-muted-foreground">Pas de téléphone dans sa fiche</p>}
            </li>
          ))}
          {people.length ? null : <li className="px-5 py-5 text-muted-foreground">Aucun contact.</li>}
        </ul>
      </Section>
      {edit ? <StepPanel step={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
      <Printout people={people} />
    </div>
  );
}

function StepPanel({ step, onClose }: { step: Step | null; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.dossier.saveRunStep);
  const remove = useSave(api.dossier.removeRunStep);
  const [time, setTime] = useState(step?.time ?? "");
  const [label, setLabel] = useState(step?.label ?? "");
  const [who, setWho] = useState(step?.who ?? "");
  const [key, setKey] = useState(step?.key ?? false);
  const [tried, setTried] = useState(false);
  const names = [...new Set(["Aïssa", ...(d.client ? [d.client.name] : []), ...d.orders.filter((o) => o.status !== "annulee").map((o) => o.vendor)])];
  const submit = async () => {
    setTried(true);
    if (!isTime(time) || !label.trim()) return;
    if ((await save.run({ eventId: d.event._id, id: step?._id, time, label, who, key }, step ? "Étape modifiée." : "Étape ajoutée.")) !== undefined) onClose();
  };
  return (
    <FormPanel
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      title={step ? "Modifier l'étape" : "Nouvelle étape"}
      submit={step ? "Enregistrer" : "Ajouter"}
      pending={save.pending}
      aside={step ? <ActionButton type="button" variant="ghost" className="mr-auto text-destructive" pending={remove.pending} onClick={() => void remove.run({ id: step._id }, "Étape supprimée.").then((r) => r !== undefined && onClose())}>Supprimer</ActionButton> : undefined}
    >
      <FieldGroup>
        <Field data-invalid={tried && !isTime(time)}><FieldLabel htmlFor={`${ids}-t`}>Heure</FieldLabel><TimeInput id={`${ids}-t`} time={time} onTime={setTime} className="w-36" aria-invalid={tried && !isTime(time)} />{tried && !isTime(time) ? <FieldError>Indiquez l&apos;heure.</FieldError> : null}</Field>
        <Field data-invalid={tried && !label.trim()}><FieldLabel htmlFor={`${ids}-l`}>Ce qui se passe</FieldLabel><Input id={`${ids}-l`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} placeholder="Arrivée du traiteur" aria-invalid={tried && !label.trim()} />{tried && !label.trim() ? <FieldError>Décrivez ce qui se passe à cette heure.</FieldError> : null}</Field>
        <Field><FieldLabel htmlFor={`${ids}-w`}>Qui s&apos;en occupe</FieldLabel><Input id={`${ids}-w`} value={who} onChange={(e) => setWho(e.target.value)} maxLength={80} list={`${ids}-names`} /><datalist id={`${ids}-names`}>{names.map((n) => <option key={n} value={n} />)}</datalist></Field>
        <label className="flex min-h-10 cursor-pointer items-center gap-3"><Checkbox checked={key} onCheckedChange={(x) => setKey(x === true)} />Moment clé, à mettre en avant</label>
      </FieldGroup>
    </FormPanel>
  );
}

const none = () => () => {};
/** La feuille de route : seule au moment d'imprimer, invisible à l'écran. */
function Printout({ people }: { people: Person[] }) {
  const { d } = useDossier();
  const browser = useSyncExternalStore(none, () => true, () => false);
  if (!browser) return null;
  const e = d.event;
  return createPortal(
    <div className="feuille-route" aria-hidden>
      <style>{`.feuille-route{display:none}@media print{@page{size:A4;margin:16mm}html,body{background:#fff!important;height:auto!important;overflow:visible!important}body>*:not(.feuille-route){display:none!important}.feuille-route{display:block;color:#111;font-size:11pt;line-height:1.4}.feuille-route h1{font-size:20pt;line-height:1.2;font-weight:600}.feuille-route h2{font-size:12pt;font-weight:600;margin:7mm 0 2mm}.feuille-route table{width:100%;border-collapse:collapse}.feuille-route td{border-top:.3mm solid #ccc;padding:2mm 3mm 2mm 0;vertical-align:top;overflow-wrap:anywhere}.feuille-route tr{break-inside:avoid}.feuille-route .h{width:20mm;font-weight:600;white-space:nowrap}.feuille-route .q{width:50mm}.feuille-route .k td{font-weight:700}}`}</style>
      <h1>{e.name}</h1>
      <p>{capital(longDay(e.date))}{e.startTime && e.endTime ? `, de ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : ""}, {e.guests} invités</p>
      <p>{e.venue === "espace" ? "Espace Events" : e.venueAddress || "Lieu choisi par le client"}</p>
      <h2>Déroulé</h2>
      <table><tbody>{d.run.map((s) => <tr key={s._id} className={s.key ? "k" : ""}><td className="h">{frenchTime(s.time)}</td><td>{s.label}</td><td className="q">{s.who}</td></tr>)}</tbody></table>
      <h2>Contacts</h2>
      <table><tbody>{people.map((p) => <tr key={p.key}><td className="q">{p.role}</td><td>{p.name}</td><td className="q">{p.phone ?? ""}</td></tr>)}</tbody></table>
      {d.material.length ? <><h2>Matériel à sortir</h2><table><tbody>{d.material.map((m) => <tr key={m._id}><td className="h">{m.needed}</td><td>{m.name}</td><td className="q">{m.place}</td></tr>)}</tbody></table></> : null}
    </div>,
    document.body,
  );
}
