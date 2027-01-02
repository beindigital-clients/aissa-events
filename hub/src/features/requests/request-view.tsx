"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeftIcon, CalendarCheckIcon, CalendarPlusIcon, CalendarSearchIcon, CalendarXIcon, CheckIcon, EllipsisIcon, FileTextIcon, InboxIcon, MessageCircleIcon, PhoneIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ActionButton, CopyButton, EmptyState, Facts, Money, Rows, StatusBadge } from "@/components/kit";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { mailHref, telHref, whatsappHref } from "@shared/contact";
import { capital, frenchTime, longDay, momentLabel, relativeDay } from "@shared/dates";
import { QUOTE_STATUS, REQUEST_SOURCE, REQUEST_STATUS } from "@shared/labels";
import { Composer } from "./composer";
import { RequestForm } from "./request-form";
import { VisitPanel } from "./visit-panel";

export type RequestData = NonNullable<FunctionReturnType<typeof api.requests.get>>;
type Message = RequestData["messages"][number];

export function RequestView({ id, onBack }: { id: string; onBack: () => void }) {
  const data = useQuery(api.requests.get, { id });
  const back = <Button variant="ghost" className="self-start lg:hidden" onClick={onBack}><ArrowLeftIcon data-icon="inline-start" />Toutes les demandes</Button>;
  if (data === undefined) return <Rows n={6} />;
  if (data === null) return <div className="flex flex-col p-4">{back}<EmptyState icon={InboxIcon} title="Cette demande n'existe plus" text="Choisissez-en une autre dans la liste." /></div>;
  return <View key={data.request._id} data={data} back={back} />;
}

function View({ data, back }: { data: RequestData; back: ReactNode }) {
  const r = data.request;
  const today = useToday();
  const [panel, setPanel] = useState<"" | "modifier" | "visite" | "classer">("");
  const archive = useSave(api.requests.archive);
  const reopen = useSave(api.requests.reopen);
  const toClient = useSave(api.requests.toClient);
  const wa = r.phone ? whatsappHref(r.phone) : null;
  const closed = r.status === "perdu" || !!r.archivedAt;
  const date = !r.eventDate || r.eventDate < today || !data.day ? "inconnue" : data.day.confirmed.length ? "prise" : data.day.options.some((e) => e._id !== r.eventId) ? "option" : "libre";
  const own = !!r.eventId && !!data.day?.confirmed.some((e) => e._id === r.eventId);
  const title = r.company ?? r.name;
  return (
    <div className="@container flex flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-5 py-4 sm:px-6">
        {back}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-xl font-semibold wrap-anywhere">{title}</h2>
              <StatusBadge {...REQUEST_STATUS[r.status]} />
              {r.archivedAt ? <StatusBadge label="Archivée" tone="neutral" /> : null}
            </div>
            <p className="text-muted-foreground">{r.company && r.company !== r.name ? `${r.name}, ` : ""}{REQUEST_SOURCE[r.source]}</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Autres actions"><EllipsisIcon /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-60">
              <DropdownMenuGroup>
                <DropdownMenuItem className="min-h-10" onSelect={() => setPanel("modifier")}>Modifier les informations</DropdownMenuItem>
                {data.client?.linked ? null : <DropdownMenuItem className="min-h-10" onSelect={() => void toClient.run({ id: r._id }, data.client ? `Demande reliée à ${data.client.name}.` : `${title} est dans vos clients.`)}>{data.client ? `Relier à ${data.client.name}` : "Ajouter aux clients"}</DropdownMenuItem>}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                {closed ? <DropdownMenuItem className="min-h-10" onSelect={() => void reopen.run({ id: r._id }, "Demande rouverte.")}>Rouvrir</DropdownMenuItem> : null}
                {r.status !== "perdu" && r.status !== "gagne" ? <DropdownMenuItem className="min-h-10" onSelect={() => setPanel("classer")}>Classer sans suite</DropdownMenuItem> : null}
                {r.archivedAt ? null : <DropdownMenuItem className="min-h-10" onSelect={() => void archive.run({ id: r._id }, "Demande archivée.")}>Archiver</DropdownMenuItem>}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start @2xl:content-stretch @2xl:grid-cols-[minmax(0,1fr)_18rem] @2xl:grid-rows-[auto_1fr]">
        <section aria-label="Projet" className="flex flex-col gap-4 border-b px-5 py-5 sm:px-6 @2xl:col-start-2 @2xl:border-b-0 @2xl:border-l @2xl:px-5">
          <div className="flex flex-col gap-0.5">
            <p className="font-serif text-2xl leading-tight wrap-anywhere">{r.eventType}</p>
            <p>{r.eventDate ? `${capital(longDay(r.eventDate))}, ${relativeDay(r.eventDate, today)}` : <span className="text-muted-foreground">Date à préciser</span>}</p>
          </div>
          {own ? null : r.eventDate && r.eventDate < today ? (
            <Notice tone="warning" icon={CalendarXIcon} title="Cette date est passée" />
          ) : date === "libre" ? (
            <Notice tone="success" icon={CalendarCheckIcon} title="Date libre à l'Espace Events" />
          ) : date === "inconnue" ? (
            <Button variant="outline" onClick={() => setPanel("modifier")}><CalendarSearchIcon data-icon="inline-start" />Indiquer la date</Button>
          ) : (
            <Notice tone={date === "prise" ? "danger" : "warning"} icon={CalendarXIcon} title={date === "prise" ? "Date déjà réservée" : "Une option est posée ce jour-là"}>
              {(date === "prise" ? data.day!.confirmed : data.day!.options).map((e) => <Link key={e._id} href={`/evenements/${e._id}`} className="block">{e.name}{e.startTime && e.endTime ? `, ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : ""}</Link>)}
            </Notice>
          )}
          <div className="grid gap-2 @sm:grid-cols-2 @2xl:grid-cols-1">
            {data.quote ? (
              <Button asChild variant={closed ? "outline" : "default"}><Link href={`/devis?fiche=${data.quote._id}`}><FileTextIcon data-icon="inline-start" />Ouvrir le devis {data.quote.number}</Link></Button>
            ) : (
              <Button asChild variant={closed ? "outline" : "default"}><Link href={`/devis/nouveau?demande=${r._id}`}><FileTextIcon data-icon="inline-start" />Préparer le devis</Link></Button>
            )}
            <Button variant="outline" onClick={() => setPanel("visite")}><CalendarPlusIcon data-icon="inline-start" />Proposer une visite</Button>
          </div>
          {data.visits.length ? <Visits visits={data.visits} today={today} /> : null}
        </section>
        <div className="flex min-w-0 flex-col @2xl:col-start-1 @2xl:row-span-2 @2xl:row-start-1">
          {r.status === "perdu" ? (
            <div className="px-5 pt-5 sm:px-6">
              <Alert>
                <XIcon />
                <AlertTitle>Classée sans suite</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-3">{r.closedReason}<ActionButton variant="outline" icon={RotateCcwIcon} pending={reopen.pending} onClick={() => void reopen.run({ id: r._id }, "Demande rouverte.")}>Rouvrir la demande</ActionButton></AlertDescription>
              </Alert>
            </div>
          ) : null}
          <Thread messages={data.messages} who={r.name} today={today} />
          <Composer data={data} date={date} />
        </div>
        <section aria-label="Coordonnées et détails" className="flex flex-col gap-5 border-t px-5 py-5 sm:px-6 @2xl:col-start-2 @2xl:border-l @2xl:px-5 @2xl:pt-5">
          <div className="flex flex-wrap gap-2 *:flex-1">
            {r.phone ? <Button asChild variant="outline"><a href={telHref(r.phone)}><PhoneIcon data-icon="inline-start" />Appeler</a></Button> : null}
            {wa ? <Button asChild variant="outline"><a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircleIcon data-icon="inline-start" />WhatsApp</a></Button> : null}
          </div>
          <Facts
            items={[
              { label: "Invités", value: r.guests },
              { label: "Souhait", value: r.wish },
              { label: "Téléphone", value: r.phone ? <span className="tnum whitespace-nowrap">{r.phone}</span> : null },
              { label: "E-mail", value: r.email ? <a href={mailHref(r.email)} className="wrap-anywhere underline-offset-4 hover:underline">{r.email}</a> : null },
              { label: "Client", value: data.client ? <Link href={`/clients?fiche=${data.client._id}`} className="text-primary underline-offset-4 hover:underline">{data.client.linked ? "" : "Déjà connu : "}{data.client.name}</Link> : null },
              { label: "Devis", value: data.quote ? <span className="inline-flex flex-wrap items-center justify-end gap-2"><Money cents={data.quote.totalCents} /><StatusBadge {...QUOTE_STATUS[data.quote.status]} /></span> : null },
              { label: "Reçue", value: momentLabel(r.receivedAt, today) },
            ]}
          />
          {r.details.length ? (
            <dl className="flex flex-col gap-3 border-t pt-4">
              {r.details.map((d, i) => (
                <div key={i} className="flex flex-col">
                  <dt className="text-muted-foreground">{d.label}</dt>
                  <dd className="whitespace-pre-line wrap-anywhere">{d.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      </div>
      {panel === "modifier" ? <RequestForm request={r} onClose={() => setPanel("")} /> : null}
      {panel === "visite" ? <VisitPanel data={data} onClose={() => setPanel("")} /> : null}
      <CloseDialog open={panel === "classer"} onClose={() => setPanel("")} id={r._id} quote={data.quote?.status === "envoye" ? data.quote.number : undefined} />
    </div>
  );
}

const Notice = ({ tone, icon: Icon, title, children }: { tone: "success" | "warning" | "danger"; icon: typeof XIcon; title: string; children?: ReactNode }) => (
  <Alert variant={tone} role="status">
    <Icon />
    <AlertTitle>{title}</AlertTitle>
    {children ? <AlertDescription>{children}</AlertDescription> : null}
  </Alert>
);

// ------------------------------------------------------------------------------------------------ fil

const RECENT = 6;
function Thread({ messages, who, today }: { messages: Message[]; who: string; today: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? messages : messages.slice(-RECENT);
  if (!messages.length) return <p className="px-5 py-8 text-muted-foreground sm:px-6">Aucun message pour le moment.</p>;
  return (
    <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      {shown.length < messages.length ? <Button variant="ghost" className="self-center" onClick={() => setAll(true)}>Afficher les {messages.length - shown.length} messages précédents</Button> : null}
      <ol className="flex flex-col gap-4">
        {shown.map((m) => <Bubble key={m._id} m={m} who={who} today={today} />)}
      </ol>
    </div>
  );
}

const VIA: Record<Message["channel"], string> = { site: "", email: "par e-mail", whatsapp: "par WhatsApp", telephone: "au téléphone", note: "" };
function Bubble({ m, who, today }: { m: Message; who: string; today: string }) {
  const remove = useSave(api.requests.removeNote);
  const note = m.channel === "note";
  const mine = m.from === "agence";
  const author = note ? "Note interne" : mine ? (m.userId ? "Vous" : "Réponse automatique") : who;
  return (
    <li className={cn("flex max-w-[92%] flex-col gap-1", mine ? "items-end self-end" : "items-start self-start", note && "w-full max-w-full items-stretch self-stretch")}>
      <p className={cn("rounded-xl px-4 py-3 whitespace-pre-line wrap-anywhere", note ? "bg-tone-amber-soft" : mine ? "bg-accent" : "bg-card ring-1 ring-border")}>{m.body}</p>
      <div className={cn("flex flex-wrap items-center gap-x-2 px-1 text-xs text-muted-foreground", mine && !note && "justify-end")}>
        <span className="min-w-0 wrap-anywhere">{[author, m.channel === "email" && mine && !m.emailId ? "" : VIA[m.channel]].filter(Boolean).join(" ")}, {momentLabel(m.at, today).replace(/^(Aujourd'hui|Hier)/, (d) => d.toLowerCase())}</span>
        {note ? <Button variant="ghost" size="icon" aria-label="Supprimer la note" disabled={remove.pending} onClick={() => void remove.run({ id: m._id }, "Note supprimée.")}><Trash2Icon /></Button> : null}
      </div>
      {m.mail ? <MailState mail={m.mail} text={m.body} /> : null}
    </li>
  );
}

/** Où en est l'e-mail. Un envoi raté se voit et se répare ici. */
function MailState({ mail, text }: { mail: NonNullable<Message["mail"]>; text: string }) {
  const retry = useSave(api.outbox.retry);
  const sent = useSave(api.outbox.markSent);
  if (mail.status === "envoye") return null;
  if (mail.status === "attente") return <p role="status" className="px-1 text-xs text-muted-foreground">L&apos;envoi part dans quelques secondes.</p>;
  const failed = mail.status === "echec";
  return (
    <Alert variant={failed ? "danger" : "warning"} className="w-auto">
      <AlertTitle>{failed ? "Ce message n'est pas parti" : "À envoyer vous-même"}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        {failed ? (mail.error ?? "La messagerie n'a pas répondu.") : `L'envoi par e-mail n'est pas encore branché. Destinataire : ${mail.to}.`}
        <span className="flex flex-wrap gap-2">
          {failed ? <ActionButton variant="outline" pending={retry.pending} icon={RotateCcwIcon} onClick={() => void retry.run({ id: mail._id }, "Nouvel envoi dans quelques secondes.")}>Réessayer</ActionButton> : null}
          <CopyButton text={text} done="Message copié." />
          <ActionButton variant="outline" pending={sent.pending} icon={CheckIcon} onClick={() => void sent.run({ id: mail._id }, "Message marqué comme envoyé.")}>Je l&apos;ai envoyé</ActionButton>
        </span>
      </AlertDescription>
    </Alert>
  );
}

// ------------------------------------------------------------------------------------------------ visites

function Visits({ visits, today }: { visits: RequestData["visits"]; today: string }) {
  const save = useSave(api.requests.setVisit);
  return (
    <section aria-label="Visites" className="flex flex-col divide-y border-y">
      {visits.map((e) => {
        const past = e.date < today;
        const label = past ? { label: "Passée", tone: "neutral" as const } : e.status === "option" ? { label: "Attend sa réponse", tone: "warning" as const } : { label: "Confirmée", tone: "success" as const };
        return (
          <div key={e._id} className="flex flex-col gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Visite {longDay(e.date, false)}{e.startTime ? `, ${frenchTime(e.startTime)}` : ""}</span>
              <StatusBadge {...label} />
            </div>
            {past ? null : (
              <div className="flex flex-wrap gap-2">
                {e.status === "option" ? <ActionButton variant="outline" icon={CheckIcon} disabled={save.pending} onClick={() => void save.run({ eventId: e._id, status: "confirme" }, "Visite confirmée.")}>Confirmer</ActionButton> : null}
                <ActionButton variant="ghost" disabled={save.pending} onClick={() => void save.run({ eventId: e._id, status: "annule" }, "Visite retirée du calendrier.")}>Retirer</ActionButton>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

// ------------------------------------------------------------------------------------------------ sans suite

const REASONS = ["Date indisponible", "Budget trop juste", "A choisi un autre lieu", "Plus de réponse", "Projet abandonné", "Message indésirable"];
function CloseDialog({ open, onClose, id, quote }: { open: boolean; onClose: () => void; id: Id<"requests">; quote?: string }) {
  const [reason, setReason] = useState("");
  const [other, setOther] = useState("");
  const close = useSave(api.requests.close);
  const value = reason === "autre" ? other.trim() : reason;
  const submit = async () => {
    if (!value || close.pending) return;
    if ((await close.run({ id, reason: value }, "Demande classée sans suite.")) !== undefined) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pourquoi la demande s&apos;arrête-t-elle ?</DialogTitle>
          <DialogDescription>Elle reste dans « Classées » et peut être rouverte. Aucun message n&apos;est envoyé.{quote ? ` Le devis ${quote} reste ouvert : annulez-le depuis « Devis et factures » pour libérer la date.` : ""}</DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-3">
          <RadioGroup value={reason} onValueChange={setReason} aria-label="Raison" className="gap-0">
            {[...REASONS, "autre"].map((x) => (
              <Field key={x} orientation="horizontal">
                <RadioGroupItem value={x} id={`raison-${x}`} />
                <FieldLabel htmlFor={`raison-${x}`} className="min-h-10 font-normal">{x === "autre" ? "Autre raison" : x}</FieldLabel>
              </Field>
            ))}
          </RadioGroup>
          {reason === "autre" ? <Input autoFocus aria-label="Précisez la raison" placeholder="Précisez la raison" value={other} maxLength={300} onChange={(e) => setOther(e.target.value)} /> : null}
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Revenir</Button>
          <ActionButton pending={close.pending} disabled={!value} onClick={() => void submit()}>Classer la demande</ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
