"use client";

import { useId, useState } from "react";
import { useQuery } from "convex/react";
import { TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ActionButton, DayInput, Panel, Pick, TimeInput } from "@/components/kit";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { capital, frenchTime, isDay, isTime, longDay } from "@shared/dates";
import type { RequestData } from "./request-view";
import { SendBar, type Way } from "./send-bar";
import { visitText } from "./templates";

const LENGTHS = [{ value: "30", label: "30 minutes" }, { value: "45", label: "45 minutes" }, { value: "60", label: "1 heure" }, { value: "90", label: "1 h 30" }] as const;
const plus = (time: string, n: number): string => {
  const t = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + n;
  return t < 1440 ? `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` : "";
};

/** Monté seulement à l'ouverture : chaque proposition part d'un formulaire vierge. */
export function VisitPanel({ data, onClose }: { data: RequestData; onClose: () => void }) {
  const p = useId();
  const today = useToday();
  const { request: r, sign } = data;
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [length, setLength] = useState<(typeof LENGTHS)[number]["value"]>("45");
  const [edited, setEdited] = useState<string | null>(null);
  const slots = useQuery(api.requests.visitSlots, {});
  const save = useSave(api.requests.proposeVisit);
  const end = isTime(time) ? plus(time, Number(length)) : "";
  const past = isDay(date) && date < today;
  const late = isTime(time) && !end;
  const ready = isDay(date) && !past && !!end;
  const taken = useQuery(api.requests.visitCheck, ready ? { date, startTime: time, endTime: end } : "skip");
  // le message suit le créneau choisi tant qu'il n'a pas été réécrit
  const text = edited ?? (ready ? visitText(r, sign, date, time) : "");
  const send = async (way: Way | undefined, done: string) => {
    if (!ready || save.pending) return;
    const id = await save.run({ id: r._id, date, startTime: time, endTime: end, ...(way ? { way, body: text } : {}) }, done);
    if (id) onClose();
  };
  const clash = taken ? [...taken.confirmed, ...taken.visits, ...taken.options] : [];
  return (
    <Panel
      open
      onClose={onClose}
      title="Proposer une visite"
      description={`À ${r.name}, à l'Espace Events`}
      footer={
        <div className="w-full">
          <SendBar to={r} mailReady={data.mailReady} subject={ready ? `Votre visite du ${longDay(date)}` : ""} text={text} noun="Visite" label="Proposer la visite" pending={save.pending} disabled={!ready} onSend={(way, done) => void send(way, done)} />
        </div>
      }
    >
      <FieldGroup>
        {slots?.length ? (
          <Field>
            <FieldLabel>Prochains créneaux libres</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              orientation="vertical"
              spacing={2}
              aria-label="Prochains créneaux libres"
              className="w-full"
              value={`${date} ${time}`}
              onValueChange={(v) => {
                if (!v) return;
                const [d, t] = v.split(" ");
                setDate(d);
                setTime(t);
              }}
            >
              {slots.map((s) => (
                <ToggleGroupItem key={s.date} value={`${s.date} ${s.startTime}`} className="h-11 w-full justify-between bg-card px-4! data-[state=on]:bg-accent data-[state=on]:text-accent-foreground">
                  <span>{capital(longDay(s.date, false))}</span>
                  <span className="tnum text-muted-foreground">{frenchTime(s.startTime)}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-3">
          <Field data-invalid={past || undefined}>
            <FieldLabel htmlFor={`${p}-d`}>Jour</FieldLabel>
            <DayInput id={`${p}-d`} day={date} onDay={setDate} min={today} aria-invalid={past || undefined} />
            {past ? <FieldError>Ce jour est passé.</FieldError> : null}
          </Field>
          <Field data-invalid={late || undefined}>
            <FieldLabel htmlFor={`${p}-t`}>Heure</FieldLabel>
            <TimeInput id={`${p}-t`} time={time} onTime={setTime} aria-invalid={late || undefined} />
            {late ? <FieldError>Cette heure est trop tardive.</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${p}-l`}>Durée</FieldLabel>
            <Pick id={`${p}-l`} value={length} onChange={setLength} options={LENGTHS} />
          </Field>
        </div>
        {clash.length ? (
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>Ce créneau est déjà occupé</AlertTitle>
            <AlertDescription>{clash.map((e) => `${e.name}${e.startTime && e.endTime ? `, de ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : ""}`).join(" ; ")}. Vous pouvez quand même garder cette heure.</AlertDescription>
          </Alert>
        ) : null}
        <Field data-disabled={!ready && edited === null ? true : undefined}>
          <FieldLabel htmlFor={`${p}-m`}>Message</FieldLabel>
          <Textarea id={`${p}-m`} rows={9} value={text} onChange={(e) => setEdited(e.target.value)} disabled={!ready && edited === null} maxLength={8000} placeholder="Choisissez un créneau : le message se prépare tout seul." />
          {edited !== null && ready ? <FieldDescription>Vérifiez que la date du message est la bonne. <button type="button" className="min-h-6 font-medium text-primary underline underline-offset-4" onClick={() => setEdited(null)}>Reprendre le message proposé</button></FieldDescription> : null}
        </Field>
        <Field>
          <FieldDescription>La visite est déjà convenue de vive voix ?</FieldDescription>
          <ActionButton variant="outline" className="h-auto min-h-10 py-2 whitespace-normal" disabled={!ready || save.pending} onClick={() => void send(undefined, "Visite ajoutée au calendrier.")}>Ajouter au calendrier sans écrire</ActionButton>
        </Field>
      </FieldGroup>
    </Panel>
  );
}
