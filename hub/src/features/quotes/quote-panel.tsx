"use client";

/** La fiche d'un devis : où il en est, ce qu'il contient, et la suite à donner. */
import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { BanIcon, BellIcon, CopyIcon, EllipsisIcon, EyeIcon, FilePlusIcon, FileXIcon, LinkIcon, PencilIcon, PenLineIcon, Trash2Icon, XCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { QuoteState } from "@convex/quotes";
import { ActionButton, Confirm, EmptyState, Facts, Money, Panel, Rows, StatusBadge } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FileLink, plural } from "@/features/catalog/pieces";
import { PdfButton } from "@/features/documents/download";
import { devisData } from "@/features/documents/types";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { lineTotal } from "@shared/catalog";
import { capital, dayInParis, frenchTime, isDay, longDay, momentLabel, shortDay } from "@shared/dates";
import { AMENDMENT_STATUS, INVOICE_KIND, QUOTE_STATUS, invoiceLabel, type Label } from "@shared/labels";
import { formatCents, formatQty, share } from "@shared/money";
import { PaperForm, Unsent } from "./parts";

export const STATE: Record<QuoteState, Label> = { ...QUOTE_STATUS, remplace: { label: "Remplacé", tone: "neutral" }, expire: { label: "Expiré", tone: "warning" }, evenement_annule: { label: "Événement annulé", tone: "danger" } };
const heading = "text-base font-semibold";
const link = "rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

export function QuotePanel({ id, open, onClose, onOpen, onInvoice }: { id: string | null; open: boolean; onClose: () => void; onOpen: (id: string) => void; onInvoice: (id: string) => void }) {
  const d = useQuery(api.quotes.get, id ? { id } : "skip");
  if (!d) return <Panel open={open} onClose={onClose} title="Devis">{d === null ? <EmptyState icon={FileXIcon} title="Ce devis n'existe plus" text="Il a peut-être été supprimé." action={<Button variant="outline" onClick={onClose}>Revenir à la liste</Button>} /> : <Rows className="p-0" />}</Panel>;
  return <Sheet key={d.quote._id} d={d} open={open} onClose={onClose} onOpen={onOpen} onInvoice={onInvoice} />;
}

type Data = NonNullable<ReturnType<typeof useQuery<typeof api.quotes.get>>>;
function Sheet({ d, open, onClose, onOpen, onInvoice }: { d: Data; open: boolean; onClose: () => void; onOpen: (id: string) => void; onInvoice: (id: string) => void }) {
  const ids = useId();
  const router = useRouter();
  const today = useToday();
  const { quote: q, state } = d;
  const id = q._id;
  const [asking, setAsking] = useState<"papier" | "refuser" | "annuler" | "supprimer" | null>(null);
  const [reason, setReason] = useState("");
  const remind = useSave(api.quotes.remind);
  const sign = useSave(api.quotes.signPaper);
  const version = useSave(api.quotes.newVersion);
  const refuse = useSave(api.quotes.refuse);
  const cancel = useSave(api.quotes.cancel);
  const remove = useSave(api.quotes.remove);
  const ttc = q.vatMode === "assujetti" ? " TTC" : "";

  const next = async () => {
    const made = await version.run({ id });
    if (made) router.push(`/devis/${made}/modifier`);
  };
  const copyLink = () => void navigator.clipboard.writeText(d.link).then(() => toast.success("Lien copié."), () => toast.error("La copie n'a pas fonctionné."));
  const pending = state === "envoye" || state === "expire";
  const canVersion = pending || state === "refuse" || state === "annule";
  const versionLabel = d.draftVersion ? `Continuer la nouvelle version` : "Préparer une nouvelle version";
  const close = (o: boolean) => {
    if (o) return;
    setAsking(null);
    setReason("");
  };

  const main =
    state === "brouillon" ? <Button asChild><Link href={`/devis/${id}/modifier`}><PencilIcon data-icon="inline-start" />Continuer le devis</Link></Button>
    : state === "envoye" && d.mail !== "sans_adresse" ? <ActionButton variant={q.sentAt && dayInParis(q.sentAt) === today ? "outline" : "default"} icon={BellIcon} pending={remind.pending} onClick={() => void remind.run({ id }, d.mail === "email" ? `Relance envoyée à ${d.client?.name ?? "votre client"}.` : "Relance prête à copier, en haut de cette fiche.")}>Relancer</ActionButton>
    : state === "envoye" ? <Button onClick={copyLink}><LinkIcon data-icon="inline-start" />Copier le lien</Button>
    : state === "signe" || state === "evenement_annule" ? (d.event ? <Button asChild><Link href={`/evenements/${d.event._id}`}>Ouvrir le dossier</Link></Button> : null)
    : state === "remplace" && d.replacedBy ? <Button onClick={() => onOpen(d.replacedBy!._id)}>Ouvrir le devis {d.replacedBy.number}</Button>
    : <ActionButton icon={FilePlusIcon} pending={version.pending} onClick={() => void next()}>{versionLabel}</ActionButton>;
  const second =
    state === "envoye" || state === "brouillon" ? <Button variant="outline" onClick={() => setAsking("papier")}><PenLineIcon data-icon="inline-start" />Signé sur papier</Button>
    : state === "signe" && d.event?.status === "confirme" ? <Button variant="outline" asChild><Link href={`/devis/${id}/modification`}><PencilIcon data-icon="inline-start" />Modifier les prestations</Link></Button>
    : null;
  const item = "min-h-10";
  return (
    <>
      <Panel
        open={open} onClose={onClose} title={q.eventName || "Événement sans nom"} description={`Devis ${q.number}, ${d.client?.name ?? "client supprimé"}`}
        footer={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions" className="mr-auto"><EllipsisIcon /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-68">
                <DropdownMenuGroup>
                  {canVersion && state === "envoye" ? <DropdownMenuItem className={item} onSelect={() => void next()}><FilePlusIcon />{versionLabel}</DropdownMenuItem> : null}
                  {state === "expire" ? <DropdownMenuItem className={item} onSelect={() => setAsking("papier")}><PenLineIcon />Le client a signé sur papier</DropdownMenuItem> : null}
                  {state !== "brouillon" && state !== "remplace" ? <DropdownMenuItem className={item} onSelect={copyLink}><LinkIcon />Copier le lien du client</DropdownMenuItem> : null}
                  <DropdownMenuItem className={item} asChild><Link href={`/devis/nouveau?copie=${id}`}><CopyIcon />Dupliquer</Link></DropdownMenuItem>
                  {pending ? <DropdownMenuItem className={item} onSelect={() => setAsking("refuser")}><XCircleIcon />Le client a refusé</DropdownMenuItem> : null}
                  {pending ? <DropdownMenuItem className={item} variant="destructive" onSelect={() => setAsking("annuler")}><BanIcon />Annuler ce devis</DropdownMenuItem> : null}
                  {state === "brouillon" ? <DropdownMenuItem className={item} variant="destructive" onSelect={() => setAsking("supprimer")}><Trash2Icon />Supprimer le brouillon</DropdownMenuItem> : null}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {second}
            {main}
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-3xl font-semibold tracking-tight"><Money cents={q.totalCents} />{ttc ? <span className="text-sm font-normal tracking-normal text-muted-foreground">{ttc}</span> : null}</p><StatusBadge {...STATE[state]} /></div>
        <Unsent message={d.unsent} link={d.link} client={d.client} mail={d.mail} waiting={state === "envoye"} what={`votre devis pour ${q.eventName}`} />
        {d.replaces && state === "brouillon" ? <Alert variant="info"><AlertTitle>Nouvelle version du devis {d.replaces.number}</AlertTitle><AlertDescription>L&apos;ancien devis reste valable jusqu&apos;à l&apos;envoi de celui-ci.</AlertDescription></Alert> : null}
        {d.draftVersion ? <Alert variant="info"><AlertTitle>Une nouvelle version est en préparation</AlertTitle><AlertDescription>Le client peut encore signer ce devis tant que le {d.draftVersion.number} n&apos;est pas envoyé.</AlertDescription></Alert> : null}
        {q.refusedReason ? <Alert><AlertTitle>{state === "refuse" ? "Raison du refus" : "Raison"}</AlertTitle><AlertDescription className="whitespace-pre-line">{q.refusedReason}</AlertDescription></Alert> : null}
        <Facts
          items={[
            { label: "Date", value: isDay(q.eventDate) ? capital(longDay(q.eventDate)) : "À préciser" },
            { label: "Horaires", value: q.startTime && q.endTime ? `${frenchTime(q.startTime)} à ${frenchTime(q.endTime)}` : undefined },
            { label: "Invités", value: q.guests || undefined },
            { label: "Lieu", value: q.venue === "espace" ? "Espace Events" : q.venueAddress || "Autre lieu" },
            { label: "Client", value: d.client ? <Link href={`/clients?fiche=${d.client._id}`} className={link}>{d.client.name}</Link> : undefined },
            { label: "Envoyé", value: q.sentAt ? momentLabel(q.sentAt, today) : undefined },
            { label: "Ouvert par le client", value: q.sentAt && !q.signature?.at ? (q.views.length ? `${q.views.length} fois, dernière lecture ${momentLabel(q.views.at(-1)!, today).toLowerCase()}` : "Pas encore") : undefined },
            { label: "Dernière relance", value: q.remindedAt && state === "envoye" ? momentLabel(q.remindedAt, today) : undefined },
            { label: "Valable jusqu'au", value: pending && isDay(q.validUntil) ? shortDay(q.validUntil, today) : undefined },
            { label: "Signé", value: q.signature ? `${shortDay(dayInParis(q.signature.at), today)} par ${q.signature.name}, ${q.signature.way === "papier" ? "sur papier" : "en ligne"}` : undefined },
            { label: "Document signé", value: d.paper ? <FileLink file={d.paper} /> : undefined },
            { label: "Remplace", value: d.replaces && state !== "brouillon" ? <button type="button" className={link} onClick={() => onOpen(d.replaces!._id)}>{d.replaces.number}</button> : undefined },
          ]}
        />
        <section aria-labelledby={`${ids}-l`} className="flex flex-col gap-3">
          <h3 id={`${ids}-l`} className={heading}>{state === "signe" && d.amendments.some((a) => a.status === "accepte") ? "Prestations du devis signé" : "Prestations"}</h3>
          {q.lines.length ? (
            <ul className="flex flex-col divide-y border-y">
              {q.lines.map((l) => <li key={l.key} className="flex items-baseline justify-between gap-4 py-2.5"><span className="min-w-0 wrap-anywhere">{l.name || "Ligne sans nom"}{l.qty === 1 ? null : <span className="text-muted-foreground">, {formatQty(l.qty)} × {formatCents(l.priceCents)}</span>}</span><Money cents={lineTotal(l)} /></li>)}
              {q.discountCents ? <li className="flex justify-between gap-4 py-2.5"><span>Remise</span><Money cents={-q.discountCents} /></li> : null}
            </ul>
          ) : <p className="text-muted-foreground">Aucune prestation pour le moment.</p>}
          {q.totalCents ? <p className="text-muted-foreground">Acompte de {formatCents(share(q.totalCents, q.depositPct))} à la signature{q.cautionCents ? `, caution de ${formatCents(q.cautionCents)}` : ""}.</p> : null}
        </section>
        {d.amendments.length ? (
          <section aria-labelledby={`${ids}-m`} className="flex flex-col gap-3">
            <h3 id={`${ids}-m`} className={heading}>{plural(d.amendments.length, "Modification").replace(/^\d+ /, "")}</h3>
            <ul className="flex flex-col divide-y border-y">{d.amendments.map((a) => <li key={a._id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><Link href={`/devis/${id}/modification`} className={link}>{a.number}</Link><span className="ml-auto"><StatusBadge {...AMENDMENT_STATUS[a.status]} /></span><Money cents={a.diffCents} sign className="min-w-20 text-right" /></li>)}</ul>
          </section>
        ) : null}
        {d.invoices.length ? (
          <section aria-labelledby={`${ids}-f`} className="flex flex-col gap-3">
            <h3 id={`${ids}-f`} className={heading}>Factures</h3>
            <ul className="flex flex-col divide-y border-y">{d.invoices.map((i) => <li key={i._id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><button type="button" onClick={() => onInvoice(i._id)} className={link}>{INVOICE_KIND[i.kind]}{i.number ? ` ${i.number}` : ""}</button><span className="ml-auto"><StatusBadge {...invoiceLabel(i, today)} /></span><Money cents={i.amountCents} className="min-w-20 text-right" /></li>)}</ul>
          </section>
        ) : null}
        {isDay(q.eventDate) && isDay(q.validUntil) ? (
          <div className="flex flex-wrap gap-2">
            <PdfButton kind="devis" data={devisData(q, d.client)} />
            {state === "remplace" ? null : <Button variant="outline" asChild><a href={`${new URL(d.link).pathname}?apercu=1`} target="_blank" rel="noopener"><EyeIcon data-icon="inline-start" />Voir comme le client</a></Button>}
          </div>
        ) : null}
      </Panel>
      <PaperForm
        key={String(asking === "papier")} open={asking === "papier"} onClose={() => setAsking(null)} client={d.client} title="Devis signé sur papier" submit="Enregistrer la signature" text="L'événement est confirmé, l'acompte est facturé et les commandes se préparent."
        onSign={async (a) => {
          const event = await sign.run({ id, ...a }, "Devis signé. L'événement est confirmé.");
          if (event) router.push(`/evenements/${event}`);
          return !!event;
        }}
      />
      <Confirm open={asking === "refuser" || asking === "annuler"} onOpenChange={close} danger={asking === "annuler"} title={asking === "annuler" ? `Annuler le devis ${q.number} ?` : "Le client a refusé ce devis ?"} text="La date se libère et le client ne peut plus signer." confirm={asking === "annuler" ? "Annuler le devis" : "Enregistrer le refus"} onConfirm={() => void (asking === "annuler" ? cancel.run({ id, reason }, "Devis annulé.") : refuse.run({ id, reason }, "Refus enregistré."))}>
        <Field><FieldLabel htmlFor={`${ids}-r`}>Raison, pour vous en souvenir</FieldLabel><Input id={`${ids}-r`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Budget, date, autre prestataire" /></Field>
      </Confirm>
      <Confirm open={asking === "supprimer"} onOpenChange={close} danger title="Supprimer ce brouillon ?" text={d.replaces ? `Le devis ${d.replaces.number} reste valable.` : "Le client ne l'a jamais reçu."} confirm="Supprimer" onConfirm={() => void remove.run({ id }, "Brouillon supprimé.").then((r) => r !== undefined && onClose())} />
    </>
  );
}
