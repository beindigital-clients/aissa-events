"use client";

import { useId, useState, type FormEvent } from "react";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, Choice, DayInput, Panel, Pick, QtyInput } from "@/components/kit";
import { contactErrors, type Errors } from "@/features/clients/client-form";
import { useSave } from "@/lib/save";
import { EVENT_TYPES } from "@shared/labels";

interface Draft { name: string; company: string; email: string; phone: string; eventType: string; eventDate: string; guests: number | undefined; wish: string; source: "telephone" | "whatsapp" | "calendly" | "manuel"; message: string }
const EMPTY: Draft = { name: "", company: "", email: "", phone: "", eventType: "", eventDate: "", guests: undefined, wish: "", source: "telephone", message: "" };
const fromRequest = (r: Doc<"requests">): Draft => ({ ...EMPTY, name: r.name, company: r.company ?? "", email: r.email ?? "", phone: r.phone ?? "", eventType: r.eventType, eventDate: r.eventDate ?? "", guests: r.guests, wish: r.wish ?? "" });

function check(d: Draft): Errors<Draft> {
  const e: Errors<Draft> = contactErrors(d);
  if (!d.name.trim() && !d.company.trim()) e.name = "Indiquez le nom de la personne.";
  if (!d.phone.trim() && !d.email.trim()) e.phone = "Ajoutez un téléphone ou une adresse e-mail.";
  if (!d.eventType) e.eventType = "Choisissez le type d'événement.";
  if (d.guests !== undefined && (!Number.isInteger(d.guests) || d.guests < 1 || d.guests > 5000)) e.guests = "Indiquez un nombre entier.";
  return e;
}

/** Saisir une demande reçue autrement que par le site, ou corriger une demande. Monté seulement à l'ouverture. */
export function RequestForm({ request, onClose, onCreated }: { request?: Doc<"requests">; onClose: () => void; onCreated?: (id: Id<"requests">) => void }) {
  const p = useId();
  const [d, setD] = useState<Draft>(() => (request ? fromRequest(request) : EMPTY));
  const [tried, setTried] = useState(false);
  const create = useSave(api.requests.create);
  const update = useSave(api.requests.update);
  const pending = create.pending || update.pending;
  const found = check(d);
  const errors = tried ? found : {};
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = Object.keys(found)[0];
    if (first) return document.getElementById(`${p}-${first}`)?.focus();
    if (pending) return;
    const { source, message, ...fields } = d;
    const args = { ...fields, eventDate: fields.eventDate || undefined };
    if (request) {
      if ((await update.run({ id: request._id, ...args }, "Demande modifiée.")) !== undefined) onClose();
    } else {
      const id = await create.run({ ...args, source, message }, "Demande enregistrée.");
      if (id) onCreated?.(id);
    }
  };
  const aria = (key: keyof Draft) => ({ id: `${p}-${key}`, "aria-invalid": !!errors[key] || undefined, "aria-describedby": errors[key] ? `${p}-${key}-err` : undefined });
  const field = (key: keyof Draft, label: string, control: React.ReactNode, className?: string) => (
    <Field data-invalid={errors[key] ? true : undefined} className={className}>
      <FieldLabel htmlFor={`${p}-${key}`}>{label}</FieldLabel>
      {control}
      {errors[key] ? <FieldError id={`${p}-${key}-err`}>{errors[key]}</FieldError> : null}
    </Field>
  );
  const types = d.eventType && !(EVENT_TYPES as readonly string[]).includes(d.eventType) ? [d.eventType, ...EVENT_TYPES] : EVENT_TYPES;
  return (
    <Panel
      open
      onClose={onClose}
      title={request ? "Modifier la demande" : "Nouvelle demande"}
      description={request ? undefined : "Un appel ou un message reçu ailleurs que sur le site"}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Revenir</Button>
          <ActionButton type="submit" form={`${p}-form`} pending={pending}>{request ? "Enregistrer" : "Enregistrer la demande"}</ActionButton>
        </>
      }
    >
      <form id={`${p}-form`} onSubmit={(e) => void submit(e)} noValidate>
      <FieldGroup>
        {request ? null : (
          <Field>
            <FieldLabel>Reçue par</FieldLabel>
            <Choice label="Reçue par" value={d.source} onChange={(source) => set({ source })} options={[{ value: "telephone", label: "Téléphone" }, { value: "whatsapp", label: "WhatsApp" }, { value: "manuel", label: "Autre" }]} />
          </Field>
        )}
        {field("name", "Nom", <Input {...aria("name")} autoFocus={!request} value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} autoComplete="off" />)}
        {field("phone", "Téléphone", <Input {...aria("phone")} type="tel" inputMode="tel" value={d.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={40} autoComplete="off" />)}
        {field("email", "Adresse e-mail", <Input {...aria("email")} type="email" inputMode="email" value={d.email} onChange={(e) => set({ email: e.target.value })} maxLength={160} autoComplete="off" />)}
        {field("company", "Entreprise, si c'en est une", <Input {...aria("company")} value={d.company} onChange={(e) => set({ company: e.target.value })} maxLength={120} autoComplete="off" />)}
        {field("eventType", "Type d'événement", <Pick id={`${p}-eventType`} value={d.eventType || undefined} onChange={(eventType) => set({ eventType })} options={types} invalid={!!errors.eventType} />)}
        <div className="grid gap-5 sm:grid-cols-2">
          {field("eventDate", "Date souhaitée", <DayInput {...aria("eventDate")} day={d.eventDate} onDay={(eventDate) => set({ eventDate })} />)}
          {field("guests", "Nombre d'invités", <QtyInput {...aria("guests")} qty={d.guests} onQty={(guests) => set({ guests })} inputMode="numeric" />)}
        </div>
        {field("wish", "Souhait principal", <Input {...aria("wish")} value={d.wish} onChange={(e) => set({ wish: e.target.value })} maxLength={500} placeholder="Décoration blanche, repas assis" autoComplete="off" />)}
        {request ? null : field("message", "Ce que la personne a demandé", <Textarea {...aria("message")} rows={4} value={d.message} onChange={(e) => set({ message: e.target.value })} maxLength={8000} />)}
      </FieldGroup>
      </form>
    </Panel>
  );
}
