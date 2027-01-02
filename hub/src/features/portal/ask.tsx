"use client";

import { useId, useState } from "react";
import { MailIcon, PhoneIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { PortalResult } from "@convex/portal";
import { Confirm } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { GestureNote, useGesture } from "./gesture";
import { BigButton, Block, Done } from "./parts";

type Contact = PortalResult["contact"];

export function ContactLinks({ contact }: { contact: Contact }) {
  return (
    <ul className="flex flex-col">
      {contact.phone ? <li><a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-11 items-center gap-3 rounded-md underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><PhoneIcon aria-hidden className="size-4 text-muted-foreground" />{contact.phone}</a></li> : null}
      {contact.email ? <li><a href={`mailto:${contact.email}`} className="inline-flex min-h-11 items-center gap-3 rounded-md underline-offset-4 outline-none wrap-anywhere hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><MailIcon aria-hidden className="size-4 text-muted-foreground" />{contact.email}</a></li> : null}
    </ul>
  );
}

/** Écrire à Aïssa. `draft` : texte proposé, par exemple pour prolonger un devis. */
export function Ask({ contact, title = "Une question ?", draft = "", main }: { contact: Contact; title?: string; draft?: string; main?: boolean }) {
  const g = useGesture();
  const id = useId();
  const [text, setText] = useState(draft);
  const [sent, setSent] = useState(false);
  const [empty, setEmpty] = useState(false);
  return (
    <Block id="question" title={title} main={main}>
      {sent ? (
        <div className="flex flex-col items-start gap-3">
          <Done>Votre message est bien parti. {contact.ownerName} vous répond par téléphone ou par e-mail.</Done>
          <Button variant="outline" className="h-auto min-h-11 py-1.5 whitespace-normal" onClick={() => { setSent(false); setText(""); }}>Écrire un autre message</Button>
        </div>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const short = text.trim().length < 3;
            setEmpty(short);
            if (short) document.getElementById(id)?.focus();
            else void g.run(api.portal.ask, { text }, "Message envoyé.").then((ok) => ok && setSent(true));
          }}
        >
          <Field data-invalid={empty || undefined}>
            <FieldLabel htmlFor={id}>Votre message à {contact.ownerName}</FieldLabel>
            <Textarea id={id} rows={4} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={empty || undefined} className="min-h-28" />
            {empty ? <p role="alert" className="text-destructive">Écrivez votre message.</p> : null}
          </Field>
          <GestureNote g={g} />
          <BigButton type="submit" variant={main ? "default" : "outline"} pending={g.pending} className="@xl:self-start">Envoyer</BigButton>
        </form>
      )}
      <ContactLinks contact={contact} />
    </Block>
  );
}

/** Refuser, avec un motif facultatif. */
export function RefuseDialog({ open, onOpenChange, title, text, confirm, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; text: string; confirm: string; onConfirm: (reason: string | undefined) => void }) {
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <Confirm open={open} onOpenChange={onOpenChange} title={title} text={text} confirm={confirm} onConfirm={() => onConfirm(reason.trim() || undefined)}>
      <Field>
        <FieldLabel htmlFor={id}>Pourquoi ? (facultatif)</FieldLabel>
        <Textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Confirm>
  );
}
