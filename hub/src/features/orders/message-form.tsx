"use client";

import { useState } from "react";
import { MailIcon, MessageCircleIcon } from "lucide-react";
import { Choice, CopyButton } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isEmail, mailHref, whatsappHref } from "@shared/contact";
import { FormPanel } from "@/features/catalog/pieces";

export interface Draft {
  to: string;
  subject: string;
  body: string;
  mailReady: boolean;
}
export type Sending = { by: "email" | "main"; to?: string; subject: string; body: string };

/**
 * Message à un prestataire, relu avant l'envoi. Sans messagerie ou sans adresse, le texte se copie ou s'ouvre dans WhatsApp, puis
 * l'envoi se note à la main.
 */
export function MessagePanel({ open, onClose, draft, name, phone, title, sent, pending, onSend }: { open: boolean; onClose: () => void; draft: Draft; name: string; phone?: string; title: string; sent: string; pending: boolean; onSend: (s: Sending) => void }) {
  const [f, setF] = useState({ to: draft.to, subject: draft.subject, body: draft.body });
  const [by, setBy] = useState<Sending["by"]>(draft.mailReady && (draft.to || !phone) ? "email" : "main");
  const [tried, setTried] = useState(false);
  const badTo = by === "email" && !isEmail(f.to.trim());
  const whatsapp = phone ? whatsappHref(phone, f.body) : null;
  const submit = () => {
    setTried(true);
    if (!badTo && f.body.trim()) onSend({ by, ...f });
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={submit} title={title} description={name} submit={by === "email" ? "Envoyer l'e-mail" : sent} pending={pending} wide>
      {draft.mailReady ? (
        <Choice label="Façon d'envoyer" value={by} onChange={setBy} options={[{ value: "email", label: "Par e-mail" }, { value: "main", label: "Je l'envoie moi-même" }]} />
      ) : (
        <Alert variant="info">
          <MailIcon />
          <AlertTitle>La messagerie n&apos;est pas encore branchée</AlertTitle>
          <AlertDescription>Copiez ce message et envoyez-le vous-même. Cliquez ensuite sur « {sent} ».</AlertDescription>
        </Alert>
      )}
      <FieldGroup>
        {by === "email" ? (
          <>
            <Field data-invalid={(tried && badTo) || undefined}>
              <FieldLabel htmlFor="m-to">Adresse e-mail</FieldLabel>
              <Input id="m-to" type="email" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-invalid={tried && badTo} autoComplete="off" />
              {draft.to ? null : <FieldDescription>Elle sera gardée sur la fiche du prestataire.</FieldDescription>}
              <FieldError>{tried && badTo ? "Indiquez une adresse e-mail complète." : null}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="m-subject">Objet</FieldLabel>
              <Input id="m-subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={200} />
            </Field>
          </>
        ) : null}
        <Field data-invalid={(tried && !f.body.trim()) || undefined}>
          <FieldLabel htmlFor="m-body">Message</FieldLabel>
          <Textarea id="m-body" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={16} className="leading-relaxed" aria-invalid={tried && !f.body.trim()} />
          <FieldError>{tried && !f.body.trim() ? "Le message est vide." : null}</FieldError>
        </Field>
      </FieldGroup>
      {by === "main" ? (
        <div className="flex flex-wrap gap-2">
          <CopyButton text={f.body} label="Copier le message" done="Message copié." />
          {whatsapp ? <Button variant="outline" asChild><a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircleIcon data-icon="inline-start" />Ouvrir WhatsApp</a></Button> : null}
          {draft.to ? <Button variant="outline" asChild><a href={mailHref(draft.to, f.subject, f.body)}><MailIcon data-icon="inline-start" />Ouvrir ma messagerie</a></Button> : null}
        </div>
      ) : null}
    </FormPanel>
  );
}
