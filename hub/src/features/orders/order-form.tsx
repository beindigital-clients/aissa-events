"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { PlusIcon, XIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { DayInput, MoneyInput, Pick, QtyInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { shortDay } from "@shared/dates";
import { formatCents } from "@shared/money";
import { FormPanel } from "@/features/catalog/pieces";

const NONE = "aucun";
type Line = { key: number; name: string; qty: number | undefined; unit: number | undefined };

/** Nouvelle commande, ou modification d'une commande pas encore facturée. */
export function OrderForm({ open, onClose, order, start, onSaved }: { open: boolean; onClose: () => void; order?: Doc<"orders">; start?: { vendorId?: string; eventId?: string }; onSaved: (id: string) => void }) {
  const choices = useQuery(api.orders.choices, {});
  const catalog = useQuery(api.catalog.list, {});
  const create = useSave(api.orders.create);
  const update = useSave(api.orders.update);
  const [tried, setTried] = useState(false);
  const [vendorId, setVendor] = useState<string>(order?.vendorId ?? start?.vendorId ?? "");
  const [eventId, setEvent] = useState<string>(order?.eventId ?? start?.eventId ?? NONE);
  const [neededOn, setNeeded] = useState(order?.neededOn ?? "");
  const [note, setNote] = useState(order?.note ?? "");
  const [lines, setLines] = useState<Line[]>(() => (order?.lines ?? [{ name: "", qty: 1, unitCents: undefined }]).map((l, key) => ({ key, name: l.name, qty: l.qty, unit: l.unitCents })));
  const edit = (key: number, patch: Partial<Line>) => setLines((x) => x.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = (l: Omit<Line, "key">) => setLines((x) => [...x.filter((y) => y.name.trim() || y.unit !== undefined), { ...l, key: Math.max(-1, ...x.map((y) => y.key)) + 1 }]);

  const vendorOk = !!choices?.vendors.some((x) => x._id === vendorId) || (!!order && vendorId === order.vendorId);
  const eventDay = choices?.events.find((e) => e._id === eventId)?.date;
  const rates = (catalog ?? []).filter((i) => i.vendorId === vendorId && vendorId && !i.archivedAt && !lines.some((l) => l.name === i.name));
  const total = lines.reduce((a, l) => a + Math.round((l.qty ?? 0) * (l.unit ?? 0)), 0);
  const bad = (l: Line) => !l.name.trim() || !l.qty || l.unit === undefined;
  const told = order && order.status !== "a_envoyer";
  const save = async () => {
    setTried(true);
    if (!vendorOk || !lines.length || lines.some(bad)) return;
    const args = { vendorId: vendorId as Id<"vendors">, eventId: eventId === NONE ? undefined : (eventId as Id<"events">), neededOn: neededOn || undefined, note, lines: lines.map((l) => ({ name: l.name, qty: l.qty!, unitCents: l.unit! })) };
    const id = order ? await update.run({ id: order._id, ...args }, told ? "Commande modifiée. Il reste à prévenir le prestataire." : "Commande modifiée.") : await create.run(args, "Commande créée. Il reste à l'envoyer.");
    if (id) onSaved(id);
  };
  const vendors = (choices?.vendors ?? []).map((x) => ({ value: x._id as string, label: `${x.name}, ${x.trade.toLowerCase()}` }));
  const events = (choices?.events ?? []).map((e) => ({ value: e._id as string, label: `${e.name}, ${shortDay(e.date)}` }));
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void save()} title={order ? `Modifier la commande ${order.number}` : "Nouvelle commande"} submit={order ? "Enregistrer" : "Créer la commande"} pending={create.pending || update.pending} wide>
      {told ? <p className="rounded-lg bg-tone-amber-soft px-4 py-3 text-tone-amber">Le prestataire a déjà reçu cette commande. Après un changement, vous devrez la lui renvoyer.</p> : null}
      {order?.auto ? <p className="text-muted-foreground">Cette commande vient du devis signé. Si le client accepte une modification, elle sera recalculée.</p> : null}
      <FieldGroup>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field data-invalid={(tried && !vendorOk) || undefined}>
            <FieldLabel htmlFor="o-vendor">Prestataire</FieldLabel>
            <Pick id="o-vendor" value={vendorId || undefined} onChange={setVendor} options={order && choices && !choices.vendors.some((x) => x._id === order.vendorId) ? [{ value: order.vendorId as string, label: "Prestataire actuel (archivé)" }, ...vendors] : vendors} invalid={tried && !vendorOk} />
            <FieldError>{tried && !vendorOk ? "Choisissez un prestataire." : null}</FieldError>
            {choices && !choices.vendors.length ? <FieldDescription>Ajoutez d&apos;abord un prestataire à votre carnet.</FieldDescription> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="o-event">Événement</FieldLabel>
            <Pick id="o-event" value={eventId} onChange={setEvent} options={[{ value: NONE, label: "Aucun événement" }, ...events, ...(order?.eventId && choices && !choices.events.some((e) => e._id === order.eventId) ? [{ value: order.eventId as string, label: "Événement actuel" }] : [])]} />
          </Field>
          <Field>
            <FieldLabel htmlFor="o-needed">Pour le</FieldLabel>
            <DayInput id="o-needed" day={neededOn} onDay={setNeeded} />
            {eventDay && !neededOn ? <FieldDescription>Sans date, celle de l&apos;événement : {shortDay(eventDay)}.</FieldDescription> : null}
          </Field>
        </div>
      </FieldGroup>
      <FieldSet>
        <FieldLegend>Prestations commandées</FieldLegend>
        <ul className="flex flex-col divide-y border-y">
          {lines.map((l, n) => (
            <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem] items-end gap-x-3 gap-y-3 py-4 sm:grid-cols-[minmax(0,1fr)_6rem_8.5rem_2.5rem]">
              <Field data-invalid={(tried && !l.name.trim()) || undefined} className="max-sm:col-span-3">
                <FieldLabel htmlFor={`o-n${l.key}`}>Prestation</FieldLabel>
                <Input id={`o-n${l.key}`} value={l.name} onChange={(e) => edit(l.key, { name: e.target.value })} maxLength={160} aria-invalid={tried && !l.name.trim()} autoComplete="off" />
              </Field>
              <Field data-invalid={(tried && !l.qty) || undefined}>
                <FieldLabel htmlFor={`o-q${l.key}`}>Quantité</FieldLabel>
                <QtyInput id={`o-q${l.key}`} qty={l.qty} onQty={(qty) => edit(l.key, { qty })} aria-invalid={tried && !l.qty} />
              </Field>
              <Field data-invalid={(tried && l.unit === undefined) || undefined}>
                <FieldLabel htmlFor={`o-u${l.key}`}>Prix unitaire HT</FieldLabel>
                <MoneyInput id={`o-u${l.key}`} cents={l.unit} onCents={(unit) => edit(l.key, { unit })} aria-invalid={tried && l.unit === undefined} />
              </Field>
              <Button type="button" variant="ghost" size="icon" aria-label={`Retirer la ligne ${n + 1}`} disabled={lines.length === 1 || (!!order?.rental && n === 0)} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><XIcon /></Button>
            </li>
          ))}
        </ul>
        {tried && lines.some(bad) ? <FieldError>Complétez chaque ligne : prestation, quantité et prix. Zéro si le prix n&apos;est pas encore connu.</FieldError> : null}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Button type="button" variant="outline" onClick={() => setLines([...lines, { key: Math.max(...lines.map((x) => x.key)) + 1, name: "", qty: 1, unit: undefined }])}><PlusIcon data-icon="inline-start" />Ajouter une ligne</Button>
          <p className="py-2 text-right">Total : <strong className="tnum text-base font-semibold">{formatCents(total)} HT</strong></p>
        </div>
        {rates.length ? (
          <div className="flex flex-col gap-2">
            <p className="text-muted-foreground">Ses tarifs dans votre catalogue</p>
            <div className="flex flex-wrap gap-2">
              {rates.map((i) => <Button key={i._id} type="button" variant="secondary" className="h-auto min-h-10 py-2 text-left whitespace-normal" onClick={() => add({ name: i.name, qty: 1, unit: i.costPending ? undefined : i.unitCostCents })}><PlusIcon data-icon="inline-start" />{i.name}{i.costPending ? "" : `, ${formatCents(i.unitCostCents)}`}</Button>)}
            </div>
          </div>
        ) : null}
      </FieldSet>
      <Field>
        <FieldLabel htmlFor="o-note">Précisions pour le prestataire</FieldLabel>
        <Textarea id="o-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} />
      </Field>
    </FormPanel>
  );
}
