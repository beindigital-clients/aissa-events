"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarXIcon, InboxIcon, SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ActionButton, DayInput, EmptyState, Panel, QtyInput, Rows, StatusBadge, TimeInput } from "@/components/kit";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { capital, daysBetween, frenchTime, isDay, isTime, longDay, shortDay } from "@shared/dates";
import { ContactButtons } from "./contact";
import { useAddress } from "./address";

type Entry = NonNullable<FunctionReturnType<typeof api.events.entry>>;

/** Panneaux du calendrier, ouverts par l'adresse : `?nouveau=visite`, `?nouveau=blocage`, `?fiche=<id>`. */
export function EntryPanels() {
  const address = useAddress();
  const fresh = address.get("nouveau");
  const id = address.get("fiche");
  const day = address.get("jour");
  const close = () => address.replace({ nouveau: null, fiche: null, jour: null });
  if (id) return <EntryPanel key={id} id={id} onClose={close} />;
  const from = isDay(day) ? day : undefined;
  if (fresh === "blocage") return <BlockForm key={from} day={from} onClose={close} />;
  if (fresh === "visite" || fresh === "1") return <VisitForm key={from} day={from} onClose={close} />;
  return null;
}

function EntryPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter();
  const entry = useQuery(api.events.entry, { id });
  const full = entry?.event.kind === "evenement";
  useEffect(() => {
    if (full) router.replace(`/evenements/${id}`);
  }, [full, id, router]);
  if (entry === undefined || full) return <Panel open onClose={onClose} title="Chargement"><Rows n={3} /></Panel>;
  if (entry === null) return <Panel open onClose={onClose} title="Fiche introuvable"><EmptyState icon={SearchXIcon} title="Cette fiche n'existe plus" text="Elle a peut-être été supprimée depuis." action={<Button variant="outline" onClick={onClose}>Revenir au calendrier</Button>} /></Panel>;
  return entry.event.kind === "blocage" ? <BlockPanel entry={entry} onClose={onClose} /> : <VisitForm entry={entry} onClose={onClose} />;
}

const plus = (time: string, minutes: number): string => {
  const t = Math.min(23 * 60 + 59, Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** Création, puis modification d'une visite. Un créneau occupé se signale, sans interdire : Aïssa décide. */
function VisitForm({ entry, day, onClose }: { entry?: Entry; day?: string; onClose: () => void }) {
  const ids = useId();
  const today = useToday();
  const e = entry?.event;
  const save = useSave(api.events.saveVisit);
  const status = useSave(api.requests.setVisit);
  const [name, setName] = useState(e?.name ?? "");
  const [date, setDate] = useState(e?.date ?? day ?? "");
  const [start, setStart] = useState(e?.startTime ?? "10:00");
  const [end, setEnd] = useState(e?.endTime ?? "10:45");
  const [guests, setGuests] = useState<number | undefined>(e ? e.guests || undefined : 2);
  const [notes, setNotes] = useState(e?.notes ?? "");
  const [tried, setTried] = useState(false);
  const cancelled = e?.status === "annule";
  const proposed = e?.status === "option";
  const timesOk = isTime(start) && isTime(end);
  const slot = useQuery(api.events.slot, isDay(date) && timesOk && end > start && !cancelled ? { date, startTime: start, endTime: end, except: e?._id } : "skip");
  const errors = {
    name: name.trim() ? "" : "Indiquez le nom de la personne.",
    date: !isDay(date) ? "Choisissez le jour de la visite." : date < today && date !== e?.date ? "Ce jour est déjà passé." : "",
    time: !timesOk ? "Indiquez l'heure de début et l'heure de fin." : end <= start ? "L'heure de fin doit être après l'heure de début." : "",
  };
  const moved = !!e && (e.date !== date || e.startTime !== start || e.endTime !== end);
  const submit = async () => {
    setTried(true);
    if (errors.name || errors.date || errors.time) return;
    const when = `${longDay(date, false)} à ${frenchTime(start)}`;
    const ok = await save.run({ id: e?._id, name, date, startTime: start, endTime: end, guests: guests ?? 0, notes }, !e ? `Visite prévue ${when}.` : moved ? `Visite déplacée au ${when}. Pensez à prévenir ${entry?.contact?.name ?? "la personne"}.` : "Visite enregistrée.");
    if (ok) onClose();
  };
  const set = async (s: "confirme" | "annule", message: string) => {
    if (e && (await status.run({ eventId: e._id, status: s }, message)) !== undefined && s === "annule") onClose();
  };
  const busy = slot?.booked.length ? `L'Espace Events est occupé à ces heures : ${slot.booked.join(", ")}.` : slot?.visits.length ? `Une autre visite est prévue à ces heures : ${slot.visits.join(", ")}.` : "";
  return (
    <Panel
      open
      onClose={onClose}
      title={e ? e.name : "Nouvelle visite"}
      description={e ? capital(longDay(e.date)) : "Une personne vient découvrir l'Espace Events."}
      footer={
        cancelled ? (
          <ActionButton pending={status.pending} onClick={() => void set("confirme", "Visite rétablie.")}>Rétablir la visite</ActionButton>
        ) : (
          <>
            {e ? <ActionButton variant="ghost" className="mr-auto text-destructive" pending={status.pending} onClick={() => void set("annule", "Visite annulée.")}>Annuler la visite</ActionButton> : <Button variant="outline" onClick={onClose}>Revenir</Button>}
            <ActionButton type="submit" form={`${ids}-form`} pending={save.pending}>{e ? "Enregistrer" : "Prévoir la visite"}</ActionButton>
          </>
        )
      }
    >
      {cancelled ? <StatusBadge tone="danger" label="Annulée" /> : null}
      {proposed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tone-amber-soft px-4 py-3">
          <p className="text-tone-amber">Proposée, en attente de réponse</p>
          <ActionButton variant="outline" pending={status.pending} onClick={() => void set("confirme", "Visite confirmée.")}>La personne a dit oui</ActionButton>
        </div>
      ) : null}
      {entry?.contact || entry?.requestId ? (
        <div className="flex flex-col gap-3">
          {entry.contact ? <ContactButtons {...entry.contact} /> : null}
          {entry.requestId ? <Button variant="link" className="h-10 w-fit px-0" asChild><Link href={`/demandes?fiche=${entry.requestId}`}><InboxIcon data-icon="inline-start" />Voir la demande</Link></Button> : null}
        </div>
      ) : null}
      <form
        id={`${ids}-form`}
        noValidate
        onSubmit={(x) => {
          x.preventDefault();
          void submit();
        }}
      >
        <FieldGroup>
          <Field data-invalid={tried && !!errors.name}>
            <FieldLabel htmlFor={`${ids}-name`}>Nom de la personne</FieldLabel>
            <Input id={`${ids}-name`} value={name} onChange={(x) => setName(x.target.value)} disabled={cancelled} aria-invalid={tried && !!errors.name} maxLength={120} autoComplete="off" />
            {tried ? <FieldError>{errors.name}</FieldError> : null}
          </Field>
          <Field data-invalid={tried && !!errors.date}>
            <FieldLabel htmlFor={`${ids}-day`}>Jour</FieldLabel>
            <DayInput id={`${ids}-day`} day={date} onDay={setDate} min={today} disabled={cancelled} aria-invalid={tried && !!errors.date} />
            {isDay(date) && !errors.date ? <FieldDescription>{capital(longDay(date))}</FieldDescription> : null}
            {tried ? <FieldError>{errors.date}</FieldError> : null}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field data-invalid={tried && !!errors.time}>
              <FieldLabel htmlFor={`${ids}-start`}>De</FieldLabel>
              <TimeInput
                id={`${ids}-start`}
                time={start}
                disabled={cancelled}
                aria-invalid={tried && !!errors.time}
                onTime={(t) => {
                  // la durée suit quand on décale le début
                  if (isTime(t) && timesOk && end > start) setEnd(plus(t, (Number(end.slice(0, 2)) - Number(start.slice(0, 2))) * 60 + Number(end.slice(3)) - Number(start.slice(3))));
                  setStart(t);
                }}
              />
            </Field>
            <Field data-invalid={tried && !!errors.time}>
              <FieldLabel htmlFor={`${ids}-end`}>À</FieldLabel>
              <TimeInput id={`${ids}-end`} time={end} onTime={setEnd} disabled={cancelled} aria-invalid={tried && !!errors.time} />
            </Field>
            {tried && errors.time ? <FieldError className="col-span-2">{errors.time}</FieldError> : null}
          </div>
          {busy ? <Alert variant="warning"><CalendarXIcon /><AlertTitle>{busy}</AlertTitle></Alert> : null}
          <Field>
            <FieldLabel htmlFor={`${ids}-guests`}>Nombre de visiteurs</FieldLabel>
            <QtyInput id={`${ids}-guests`} qty={guests} onQty={(n) => setGuests(n === undefined ? undefined : Math.round(n))} disabled={cancelled} className="w-32" />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${ids}-notes`}>Notes</FieldLabel>
            <Textarea id={`${ids}-notes`} value={notes} onChange={(x) => setNotes(x.target.value)} disabled={cancelled} maxLength={2000} rows={4} />
          </Field>
        </FieldGroup>
      </form>
    </Panel>
  );
}

function BlockForm({ day, onClose }: { day?: string; onClose: () => void }) {
  const ids = useId();
  const today = useToday();
  const save = useSave(api.events.block);
  const [from, setFrom] = useState(day ?? "");
  const [to, setTo] = useState(day ?? "");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const error = !isDay(from) || !isDay(to) ? "Choisissez le premier et le dernier jour." : from < today ? "Ce jour est déjà passé." : to < from ? "Le dernier jour doit être après le premier." : "";
  const n = error ? 0 : daysBetween(from, to) + 1;
  const submit = async () => {
    setTried(true);
    if (error) return;
    if (await save.run({ from, to, reason }, n > 1 ? `${n} jours bloqués.` : "Date bloquée.")) onClose();
  };
  return (
    <Panel open onClose={onClose} title="Bloquer une date" description="Plus personne ne pourra réserver l'Espace Events ces jours-là." footer={<><Button variant="outline" onClick={onClose}>Revenir</Button><ActionButton type="submit" form={`${ids}-form`} pending={save.pending}>{n > 1 ? `Bloquer ${n} jours` : "Bloquer la date"}</ActionButton></>}>
      <form
        id={`${ids}-form`}
        noValidate
        onSubmit={(x) => {
          x.preventDefault();
          void submit();
        }}
      >
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={tried && !!error}>
              <FieldLabel htmlFor={`${ids}-from`}>Premier jour</FieldLabel>
              <DayInput
                id={`${ids}-from`}
                day={from}
                min={today}
                aria-invalid={tried && !!error}
                onDay={(d) => {
                  setFrom(d);
                  if (!to || to < d || to === from) setTo(d);
                }}
              />
            </Field>
            <Field data-invalid={tried && !!error}>
              <FieldLabel htmlFor={`${ids}-to`}>Dernier jour</FieldLabel>
              <DayInput id={`${ids}-to`} day={to} onDay={setTo} min={from || today} aria-invalid={tried && !!error} />
            </Field>
            {tried && error ? <FieldError className="sm:col-span-2">{error}</FieldError> : null}
          </div>
          <Field>
            <FieldLabel htmlFor={`${ids}-why`}>Motif</FieldLabel>
            <Input id={`${ids}-why`} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="Congés, travaux" maxLength={80} />
            <FieldDescription>Visible par vous seule, dans le calendrier.</FieldDescription>
          </Field>
        </FieldGroup>
      </form>
    </Panel>
  );
}

function BlockPanel({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const { event: e, run } = entry;
  const free = useSave(api.events.unblock);
  const go = async (id: Id<"events">, all: boolean) => {
    if (await free.run({ id, all }, all ? `${run.length} jours débloqués.` : "Date débloquée.")) onClose();
  };
  return (
    <Panel
      open
      onClose={onClose}
      title={e.name}
      description={capital(longDay(e.date))}
      footer={
        <>
          <ActionButton variant={run.length > 1 ? "outline" : "default"} pending={free.pending} onClick={() => void go(e._id, false)}>Débloquer ce jour</ActionButton>
          {run.length > 1 ? <ActionButton pending={free.pending} onClick={() => void go(e._id, true)}>Débloquer les {run.length} jours</ActionButton> : null}
        </>
      }
    >
      <p>{run.length > 1 ? `L'Espace Events est fermé à la réservation du ${shortDay(run[0])} au ${shortDay(run[run.length - 1])}.` : "L'Espace Events est fermé à la réservation ce jour-là."}</p>
    </Panel>
  );
}
