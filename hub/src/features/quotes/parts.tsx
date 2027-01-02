"use client";

/** Pièces communes aux devis, aux factures et aux modifications. */
import { useId, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { CheckIcon, CircleAlertIcon, CircleCheckIcon, CloudOffIcon, MailIcon, MessageCircleIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import type { MailWay } from "@convex/quotes";
import { ActionButton, CopyButton, DayInput } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { FileField, FormPanel, useFile } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { mailHref, whatsappHref } from "@shared/contact";
import { isDay } from "@shared/dates";
import type { Check } from "@shared/quotes";
import type { SaveState } from "./autosave";
import { greeting } from "@shared/labels";

type Client = Pick<Doc<"clients">, "name" | "email" | "phone" | "contactName">;

/** La marge ne se montre qu'à la personne qui administre le hub. */
export const useAdmin = (): boolean => useQuery(api.auth.me, {})?.role === "admin";

/**
 * Ce qui reste à transmettre à la main : l'envoi automatique n'est pas branché, a échoué, ou le client n'a pas d'adresse.
 * `waiting` : sans message préparé, faut-il quand même rappeler de transmettre le lien ?
 */
export function Unsent({ message, link, client, mail, waiting, what }: { message: Doc<"emails"> | null; link: string; client: Client | null; mail: MailWay; waiting: boolean; what: string }) {
  const sent = useSave(api.outbox.markSent);
  const alone = !message && mail === "sans_adresse" && waiting;
  if (!message && !alone) return null;
  const text = message ? [message.body, message.action ? `${message.action.label} : ${message.action.url}` : ""].filter(Boolean).join("\n\n") : `${greeting(client)},\n\nVoici ${what} : ${link}\n\nJe reste disponible pour toute question.`;
  const wa = client?.phone ? whatsappHref(client.phone, text) : null;
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{message?.status === "echec" ? "L'e-mail n'est pas parti" : "À envoyer vous-même"}</AlertTitle>
      <AlertDescription>
        <p>{message?.status === "echec" ? "Envoyez ce message autrement, ou vérifiez l'adresse du client." : message ? "L'envoi automatique n'est pas encore branché. Le message est prêt." : "Ce client n'a pas d'adresse e-mail. Le message est prêt, avec le lien."}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <CopyButton text={text} label="Copier le message" done="Message copié." />
          {wa ? <Button variant="outline" asChild className="no-underline!"><a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircleIcon data-icon="inline-start" />WhatsApp</a></Button> : null}
          {message && client?.email ? <Button variant="outline" asChild className="no-underline!"><a href={mailHref(client.email, message.subject, text)}><MailIcon data-icon="inline-start" />Ma messagerie</a></Button> : null}
          {message ? <ActionButton variant="outline" icon={CheckIcon} pending={sent.pending} onClick={() => void sent.run({ id: message._id }, "Noté comme envoyé.")}>C&apos;est envoyé</ActionButton> : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}

export interface PaperAnswer { name: string; day: string; storageId?: Id<"_storage">; fileName?: string }
/** Signature donnée sur papier : qui, quand, et le document numérisé. `onSign` rend vrai quand c'est enregistré. */
export function PaperForm({ open, onClose, title, text, submit, client, onSign }: { open: boolean; onClose: () => void; title: string; text: string; submit: string; client: Client | null; onSign: (a: PaperAnswer) => Promise<boolean> }) {
  const ids = useId();
  const today = useToday();
  const file = useFile();
  const [name, setName] = useState(client?.contactName ?? client?.name ?? "");
  const [day, setDay] = useState(today);
  const [doc, setDoc] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const bad = !isDay(day) || day > today;
  const submitted = async () => {
    if (!name.trim() || bad || pending) return;
    setPending(true);
    try {
      const sent = doc ? await file.upload(doc) : null;
      if (doc && !sent) return;
      if (await onSign({ name, day, storageId: sent?.storageId, fileName: sent?.name })) onClose();
    } finally {
      setPending(false);
    }
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void submitted()} title={title} description={text} submit={submit} pending={pending}>
      <FieldGroup>
        <Field data-invalid={!name.trim()}>
          <FieldLabel htmlFor={`${ids}-n`}>Signé par</FieldLabel>
          <Input id={`${ids}-n`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-invalid={!name.trim()} />
          {name.trim() ? null : <FieldError>Indiquez le nom de la personne qui a signé.</FieldError>}
        </Field>
        <Field data-invalid={bad}>
          <FieldLabel htmlFor={`${ids}-d`}>Signé le</FieldLabel>
          <DayInput id={`${ids}-d`} day={day} onDay={setDay} max={today} aria-invalid={bad} />
          {bad ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}
        </Field>
        <FileField label="Document signé, si vous l'avez numérisé" file={doc} onFile={setDoc} />
      </FieldGroup>
    </FormPanel>
  );
}

const ICON = { bloque: CircleAlertIcon, attention: TriangleAlertIcon, ok: CircleCheckIcon };
const TONE = { bloque: "text-tone-copper", attention: "text-tone-amber", ok: "text-tone-green" };
const LEVEL = { bloque: "À corriger avant l'envoi", attention: "À vérifier", ok: "En ordre" };
/** Contrôles avant l'envoi, du plus urgent au plus sûr. `onGo` mène au champ concerné. */
export const Checks = ({ checks, onGo }: { checks: Check[]; onGo: (key: string) => void }) => (
  <ul className="flex flex-col divide-y">
    {checks.map((c) => {
      const Icon = ICON[c.level];
      return (
        <li key={c.key} className="flex gap-2.5 py-2.5 first:pt-0 last:pb-0">
          <Icon aria-label={LEVEL[c.level]} className={cn("mt-0.5 size-4 shrink-0", TONE[c.level])} />
          <div className="min-w-0 flex-1">
            {c.level === "ok" ? <p className="font-medium">{c.title}</p> : <button type="button" onClick={() => onGo(c.key)} className="touch-target rounded-sm text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{c.title}</button>}
            {c.detail ? <p className="text-muted-foreground wrap-anywhere">{c.detail}</p> : null}
          </div>
        </li>
      );
    })}
  </ul>
);

const SAVE_TEXT: Record<SaveState, string> = { rien: "", attente: "Choisissez le client pour enregistrer le brouillon", modifie: "Modifié", envoi: "Enregistrement", enregistre: "Enregistré", erreur: "Pas enregistré" };
export const SaveStatus = ({ state, idle }: { state: SaveState; idle?: string }) => (
  <p role="status" className={cn("flex min-w-0 items-center gap-1.5 text-muted-foreground", state === "erreur" && "text-tone-copper")}>
    {state === "envoi" ? <Spinner className="size-4" aria-hidden role="presentation" /> : state === "enregistre" ? <CheckIcon aria-hidden className="size-4 text-tone-green" /> : state === "erreur" ? <CloudOffIcon aria-hidden className="size-4" /> : null}
    <span>{state === "rien" ? (idle ?? "") : SAVE_TEXT[state]}</span>
  </p>
);
/** L'enregistrement a échoué : la raison, et de quoi repartir. */
export const SaveError = ({ error, onRetry }: { error: string | null; onRetry: () => void }) =>
  error ? (
    <Alert variant="danger" className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <CloudOffIcon />
      <div className="min-w-0 flex-1 basis-64"><AlertTitle>Les dernières modifications ne sont pas enregistrées</AlertTitle><AlertDescription>{error}</AlertDescription></div>
      {error.includes("Rechargez") ? <Button variant="outline" onClick={() => window.location.reload()}>Recharger la page</Button> : <Button variant="outline" onClick={onRetry}>Réessayer</Button>}
    </Alert>
  ) : null;

/** Barre d'actions d'une page entière, toujours visible sous l'en-tête. */
export const Bar = ({ children }: { children: ReactNode }) => (
  <div className="top-16 z-10 border-b sm:sticky bg-background/95 backdrop-blur-sm">
    <div className="mx-auto flex min-h-16 w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-8">{children}</div>
  </div>
);
/** Page d'édition : le contenu à gauche, le récapitulatif à droite, qui reste à l'écran. */
export const Split = ({ children, aside }: { children: ReactNode; aside: ReactNode }) => (
  <div className="mx-auto grid w-full max-w-7xl items-start gap-6 px-4 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_21rem]">
    <div className="flex min-w-0 flex-col gap-6">{children}</div>
    <aside aria-label="Récapitulatif" className="flex flex-col divide-y rounded-xl bg-card ring-1 ring-border *:p-5 xl:sticky xl:top-36 xl:max-h-[calc(100svh-10rem)] xl:overflow-y-auto">{aside}</aside>
  </div>
);
/** Sur un petit écran, le total reste visible en bas. */
export const BottomTotal = ({ label, children }: { label: string; children: ReactNode }) => (
  <div aria-hidden className="sticky bottom-0 z-10 flex items-baseline justify-between gap-4 border-t bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 xl:hidden"><span className="text-muted-foreground">{label}</span><span className="text-xl font-semibold">{children}</span></div>
);
/** Mène au champ : il défile au milieu de l'écran et prend le curseur. */
export function goTo(id: string): void {
  const el = document.getElementById(id);
  el?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  el?.focus({ preventScroll: true });
}
