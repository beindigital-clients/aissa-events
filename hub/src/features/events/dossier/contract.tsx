"use client";

import Link from "next/link";
import { CheckIcon, ChevronDownIcon, ExternalLinkIcon, FileTextIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton, EmptyState, Money, Section, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { PdfButton } from "@/features/documents/download";
import { avenantData, devisData } from "@/features/documents/types";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { capital, dayInParis, longDay, momentLabel, shortDay } from "@shared/dates";
import { AMENDMENT_STATUS, QUOTE_STATUS } from "@shared/labels";
import { copyLink } from "./header";
import { useDossier } from "./shared";

export function ContractTab() {
  const { d, closed, goTab } = useDossier();
  const remind = useSave(api.quotes.remind);
  const q = d.quote;
  if (!q) return <Section><EmptyState icon={FileTextIcon} title="Aucun contrat" text="Cet événement n'est relié à aucun devis." /></Section>;
  const s = q.signature;
  const seen = q.views.at(-1);
  const trail = [
    { name: "Envoyé", ok: !!q.sentAt, text: q.sentAt ? capital(longDay(dayInParis(q.sentAt))) : "Pas encore envoyé" },
    ...(s?.way === "en_ligne" && !seen ? [] : [{ name: "Ouvert par le client", ok: !!seen, text: seen ? `${momentLabel(seen, d.today)}${q.views.length > 1 ? `, ${q.views.length} fois en tout` : ""}` : s ? "Aucune ouverture en ligne" : "Pas encore" }]),
    { name: s ? "Signé" : "Signature", ok: !!s, text: s ? `Par ${s.name}, ${momentLabel(s.at, d.today).toLowerCase()}, ${s.way === "papier" ? "sur papier" : "en ligne"}` : "En attente" },
  ];
  const waiting = d.amendments.some((a) => a.status === "envoye");
  const canChange = d.event.status === "confirme" && !!s;
  const past = d.amendments.filter((a) => a.status !== "brouillon");
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-5 max-xl:order-2">
        <section aria-label="Contrat" className="rounded-xl bg-card px-5 py-6 ring-1 ring-border sm:px-10 sm:py-9">
          <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 border-b pb-5">
            <div><h2 className="font-serif text-2xl">Contrat de prestation</h2><p className="text-muted-foreground">Joint au devis {q.number}</p></div>
            <div className="sm:text-right"><p className="font-medium">{d.client?.name}</p><p className="text-muted-foreground">{capital(longDay(q.eventDate))}, {q.guests} invités</p><p><Money cents={q.totalCents} /> TTC à la signature</p></div>
          </div>
          <ol className="mt-5 flex flex-col gap-5">
            {q.clauses.map((c, i) => <li key={c.key}><h3 className="font-semibold">{i + 1}. {c.title}</h3><p className="mt-1 max-w-prose leading-relaxed whitespace-pre-wrap">{c.body}</p></li>)}
          </ol>
          {s ? <p className="mt-6 border-t pt-4 text-muted-foreground">Contrat signé, il ne peut plus être changé. Les modifications passent par un accord séparé.</p> : null}
        </section>
        {past.length ? (
          <Section title="Modifications du contrat" flush>
            <ul className="divide-y border-t">
              {past.map((a) => (
                <li key={a._id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.number}</span><StatusBadge {...AMENDMENT_STATUS[a.status]} /></p>
                    <ul className="mt-1 text-muted-foreground">
                      {a.changes.rows.map((r) => <li key={`${r.kind}${r.name}`}>{r.name} : {r.kind === "ajoute" ? "ajouté, " : r.kind === "retire" ? "retiré, " : ""}{r.detail}</li>)}
                      {a.changes.other.map((o) => <li key={o.label}>{o.label} : {o.before} devient {o.after}</li>)}
                    </ul>
                    {a.signature ? <p className="mt-1">Accepté par {a.signature.name}, le {shortDay(dayInParis(a.signature.at), d.today)}{a.signature.way === "papier" ? ", sur papier" : ""}</p> : null}
                    {a.refusedReason ? <p className="mt-1">Refus : {a.refusedReason}</p> : null}
                  </div>
                  <div className="flex items-center gap-3"><Money cents={a.diffCents} sign className="font-medium" /><PdfButton kind="avenant" data={avenantData(a, q, d.client, a.changes)} aria-label={`Télécharger la modification ${a.number} en PDF`}>PDF</PdfButton></div>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
      <Section title="Signature" action={<StatusBadge {...QUOTE_STATUS[q.status]} />}>
        <ol className="flex flex-col">
          {trail.map((t, i) => (
            <li key={t.name} className="relative flex gap-3.5 pb-5 last:pb-0">
              {i < trail.length - 1 ? <span aria-hidden className="absolute top-7 bottom-0 left-3.5 w-px bg-border" /> : null}
              <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full", t.ok ? "bg-tone-green-soft text-tone-green" : "ring-1 ring-input")}>{t.ok ? <CheckIcon className="size-4" /> : null}</span>
              <span className="min-w-0"><span className="block font-medium">{t.name}</span><span className="text-muted-foreground">{t.text}</span></span>
            </li>
          ))}
        </ol>
        {s?.hash ? (
          <details className="group mt-4 rounded-lg bg-muted px-4 py-1">
            <summary className="flex min-h-10 cursor-pointer items-center justify-between rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">Preuve de signature<ChevronDownIcon aria-hidden className="size-4 transition-transform group-open:rotate-180" /></summary>
            <dl className="flex flex-col gap-2 pb-3 text-xs break-all text-muted-foreground">
              {s.ip ? <div><dt className="inline">Adresse de connexion : </dt><dd className="inline">{s.ip}</dd></div> : null}
              {s.userAgent ? <div><dt className="inline">Appareil : </dt><dd className="inline">{s.userAgent}</dd></div> : null}
              <div><dt className="inline">Empreinte du document : </dt><dd className="inline">{s.hash}</dd></div>
            </dl>
          </details>
        ) : null}
        <div className="mt-5 flex flex-col gap-2">
          {canChange && waiting ? <Button onClick={() => goTab("prestations")}>Voir la modification en attente</Button> : canChange ? <Button asChild><Link href={`/devis/${q._id}/modification`}>Modifier les prestations</Link></Button> : null}
          {q.status === "envoye" && !closed ? (
            <>
              {d.client?.email ? <ActionButton pending={remind.pending} onClick={() => void remind.run({ id: q._id }, d.mailReady ? `Relance envoyée à ${d.client?.name}.` : "Relance préparée. Copiez-la dans l'onglet Suivi pour l'envoyer.")}>Relancer le client</ActionButton> : <Button onClick={() => copyLink(q.portal)}>Copier le lien à signer</Button>}
              <Button variant="outline" asChild><Link href={`/devis?fiche=${q._id}`}>Le client a signé sur papier</Link></Button>
            </>
          ) : null}
          <PdfButton kind="devis" data={devisData(q, d.client)}>Devis et contrat en PDF</PdfButton>
          {q.status === "brouillon" ? null : <Button variant="outline" asChild><a href={q.portal} target="_blank" rel="noopener"><ExternalLinkIcon data-icon="inline-start" />Voir l&apos;espace client</a></Button>}
        </div>
      </Section>
    </div>
  );
}
