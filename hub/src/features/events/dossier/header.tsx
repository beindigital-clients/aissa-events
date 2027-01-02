"use client";

import Image from "next/image";
import Link from "next/link";
import { BanIcon, CheckIcon, ExternalLinkIcon, LinkIcon, MoreHorizontalIcon, PencilIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Money, StatusBadge } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { capital, dayInParis, frenchTime, longDay } from "@shared/dates";
import { EVENT_STATUS } from "@shared/labels";
import { photoOf } from "@/features/portal/photos";
import { ContactButtons } from "../contact";
import { countdown } from "../planning";
import { useDossier } from "./shared";

export const copyLink = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success("Lien de l'espace client copié."), () => toast.error("La copie n'a pas fonctionné."));

/** `brief` : sur un téléphone ou une tablette, hors de l'onglet Suivi, l'en-tête laisse la place au travail en cours. */
export function Header({ brief }: { brief: boolean }) {
  const { d, closed, admin, open } = useDossier();
  const { event: e, client, quote } = d;
  const place = e.venue === "espace" ? "Espace Events" : (e.venueAddress ?? "Dans un autre lieu");
  const hours = e.startTime && e.endTime ? `de ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : "horaires à préciser";
  const done = d.tasks.filter((t) => t.doneAt !== undefined).length;
  // un brouillon n'a pas encore d'espace client
  const portal = quote && quote.status !== "brouillon" ? quote.portal : null;
  const canCancel = admin && (e.status === "confirme" || e.status === "option");
  const photo = photoOf(e.type);
  const toWarn = closed ? d.orders.filter((o) => o.status === "annulee" && o.changed) : [];
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-5">
          <span className="relative hidden h-32 w-44 shrink-0 overflow-hidden rounded-xl xl:block"><Image src={photo.src} alt="" fill sizes="12rem" loading="eager" className="object-cover" style={{ objectPosition: photo.position }} /></span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2"><Badge variant="accent">{e.type}</Badge><StatusBadge {...EVENT_STATUS[e.status]} /></div>
            <h1 className="font-serif text-3xl leading-tight font-normal tracking-tight text-balance break-words">{e.name}</h1>
            <p className="text-muted-foreground">{capital(longDay(e.date))}, <span className="whitespace-nowrap">{hours}</span><br />{e.guests} invités, {place}</p>
          </div>
        </div>
        <dl className={cn("flex gap-x-10 gap-y-3", brief && "max-lg:hidden")}>
          <div>
            <dt className="text-muted-foreground">Montant TTC</dt>
            <dd className="text-2xl font-semibold tracking-tight"><Money cents={e.totalCents} /></dd>
            {d.invoices.length ? <dd className="text-xs text-muted-foreground"><Money cents={d.invoices.filter((i) => i.status === "payee").reduce((a, i) => a + i.amountCents, 0)} /> reçus</dd> : null}
          </div>
          {closed ? null : (
            <div>
              <dt className="text-muted-foreground">{d.left >= 0 ? "Jours restants" : "Jours passés"}</dt>
              <dd className="tnum text-2xl font-semibold tracking-tight">{countdown(d.left)}</dd>
              {d.tasks.length ? <dd className="text-xs text-muted-foreground">{done} sur {d.tasks.length} étapes</dd> : null}
            </div>
          )}
        </dl>
      </div>
      <div className={cn("flex flex-wrap items-center gap-2", brief && "max-lg:hidden")}>
        {client ? (
          <>
            <Button variant="link" className="h-10 px-0 pr-2 underline" asChild><Link href={`/clients?fiche=${client._id}`}>{client.name}</Link></Button>
            <ContactButtons name={client.contactName ?? client.name} phone={client.phone} email={client.email} />
          </>
        ) : null}
        <div className="flex gap-2 sm:ml-auto">
          {portal ? <Button variant="outline" asChild><a href={portal} target="_blank" rel="noopener"><ExternalLinkIcon data-icon="inline-start" />Espace client</a></Button> : null}
          {portal || !closed ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions"><MoreHorizontalIcon /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-64">
                {portal ? <DropdownMenuItem className="min-h-10" onSelect={() => copyLink(portal)}><LinkIcon />Copier le lien de l&apos;espace client</DropdownMenuItem> : null}
                {closed ? null : <DropdownMenuItem className="min-h-10" onSelect={() => open({ kind: "details" })}><PencilIcon />Modifier le nom et les horaires</DropdownMenuItem>}
                {canCancel ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" className="min-h-10" onSelect={() => open({ kind: "annuler" })}><BanIcon />Annuler l&apos;événement</DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      {closed ? (
        <Alert variant="danger">
          <TriangleAlertIcon />
          <AlertTitle>Événement annulé{e.cancelledAt ? ` le ${longDay(dayInParis(e.cancelledAt))}` : ""}</AlertTitle>
          <AlertDescription>
            {e.cancelReason ? <p>{e.cancelReason}</p> : null}
            {toWarn.length ? <p>Prestataires à prévenir : {toWarn.map((o) => (o.phone ? `${o.vendor} (${o.phone})` : o.vendor)).join(", ")}.</p> : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </header>
  );
}

/** Signature, Acompte, Préparation, Jour J, et Bilan pour l'administration. Sans la place pour toutes, seule celle en cours s'écrit. */
export function Steps({ brief }: { brief: boolean }) {
  const { d, closed, admin } = useDossier();
  if (closed) return null;
  const { event: e } = d;
  const signed = e.status !== "option";
  const over = e.status === "termine";
  const deposits = d.invoices.filter((i) => i.kind === "acompte" && i.status !== "annulee");
  const done = d.tasks.filter((t) => t.doneAt !== undefined).length;
  const list = [
    { name: "Signature", ok: signed, now: "En attente" },
    { name: "Acompte", ok: signed && deposits.every((i) => i.status === "payee"), now: "À recevoir" },
    { name: "Préparation", ok: over, now: d.tasks.length ? `${done} sur ${d.tasks.length}` : "En cours" },
    { name: "Jour J", ok: over, now: "Aujourd'hui" },
    ...(admin ? [{ name: "Bilan", ok: !!e.review, now: "À faire" }] : []),
  ];
  // le jour même, l'étape en cours est le jour J
  if (e.status === "confirme" && d.left <= 0) list[2].ok = true;
  const current = list.findIndex((s) => !s.ok);
  const now = current < 0 ? null : list[current];
  return (
    <section aria-label="Étapes du dossier" className={cn("@container rounded-xl bg-card px-5 py-4 ring-1 ring-border", brief && "max-lg:hidden")}>
      <div className="@min-[54rem]:hidden">
        <div aria-hidden className="flex gap-1.5">{list.map((s, i) => <span key={s.name} className={cn("h-1.5 flex-1 rounded-full", s.ok ? "bg-tone-green" : i === current ? "bg-primary" : "bg-secondary")} />)}</div>
        <p className="mt-2.5 font-medium">{now ? `Étape ${current + 1} sur ${list.length} : ${now.name}` : "Dossier complet"}{now ? <span className="font-normal text-muted-foreground">, {now.now.toLowerCase()}</span> : null}</p>
      </div>
      <ol className="flex items-center gap-4 @max-[54rem]:hidden">
        {list.map((s, i) => (
          <li key={s.name} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-4", i < list.length - 1 && "flex-1")}>
            <span className="flex items-center gap-3">
              <span aria-hidden className={cn("tnum grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold", s.ok ? "bg-tone-green-soft text-tone-green" : i === current ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground ring-1 ring-input")}>{s.ok ? <CheckIcon className="size-4" /> : i + 1}</span>
              <span className="leading-tight whitespace-nowrap"><span className={cn("block", (s.ok || i === current) && "font-medium")}>{s.name}</span><span className="text-xs text-muted-foreground">{s.ok ? "Terminé" : i === current ? s.now : "À venir"}</span></span>
            </span>
            {i < list.length - 1 ? <span aria-hidden className={cn("h-px min-w-2 flex-1", s.ok ? "bg-tone-green/40" : "bg-border")} /> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
