"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLinkIcon, PackageIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton, EmptyState, Money, Section, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useSave } from "@/lib/save";
import { dayInParis, shortDay } from "@shared/dates";
import { includesText, lineTotal } from "@shared/catalog";
import { formatCents, formatQty } from "@shared/money";
import { PaperPanel } from "./dialogs";
import { useDossier } from "./shared";

/** « 45 personnes », « 1 forfait ». */
const withUnit = (l: { qty: number; unit?: string }) => `${formatQty(l.qty)}${l.unit ? ` ${l.unit}${l.qty >= 2 && !l.unit.endsWith("s") ? "s" : ""}` : ""}`;
const CHANGE = { ajoute: { label: "Ajouté", tone: "success" }, modifie: { label: "Modifié", tone: "info" }, retire: { label: "Retiré", tone: "danger" } } as const;

export function Services() {
  const { d } = useDossier();
  const { event: e } = d;
  const pending = d.amendments.find((a) => a.status === "envoye");
  const draft = d.amendments.find((a) => a.status === "brouillon");
  const canChange = e.status === "confirme" && !!d.quote && !pending;
  const gross = d.lines.reduce((a, l) => a + lineTotal(l), 0);
  return (
    <div className="flex flex-col gap-5">
      {pending && d.quote ? <Pending amendment={pending} /> : null}
      <Section title="Prestations en vigueur" action={canChange ? <Button asChild><Link href={`/devis/${d.quote!._id}/modification`}>{draft ? "Reprendre la modification" : "Modifier les prestations"}</Link></Button> : undefined} flush>
        {d.lines.length ? (
          <>
            <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_9rem_7rem_7rem_7rem] gap-x-4 border-t px-5 py-2.5 text-xs font-medium text-muted-foreground lg:grid"><span>Prestation</span><span>Fournie par</span><span className="text-right">Quantité</span><span className="text-right">Prix unitaire</span><span className="text-right">Total TTC</span></div>
            <ul className="divide-y border-t">
              {d.lines.map((l) => (
                <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-5 py-3.5 lg:grid-cols-[minmax(0,1fr)_9rem_7rem_7rem_7rem] lg:items-baseline">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{l.name}</p>
                    {l.parts.length ? <p className="mt-0.5 max-w-prose text-muted-foreground">Comprend : {l.parts.map((p) => `${p.qty !== 1 ? `${formatQty(p.qty)} × ` : ""}${p.name}`).join(", ")}</p> : l.description ? <p className="mt-0.5 max-w-prose text-muted-foreground">{l.description}</p> : null}
                    <p className="mt-1 text-muted-foreground lg:hidden">{l.source}, {withUnit(l)} × <Money cents={l.priceCents} /></p>
                  </div>
                  <span className="text-muted-foreground max-lg:hidden">{l.source}</span>
                  <span className="tnum text-right max-lg:hidden">{withUnit(l)}</span>
                  <Money cents={l.priceCents} className="text-right max-lg:hidden" />
                  <Money cents={lineTotal(l)} className="text-right font-medium" />
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-1.5 border-t bg-muted/50 px-5 py-4">
              {e.discountCents > 0 ? (
                <>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Sous-total</dt><dd><Money cents={gross} /></dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Remise</dt><dd><Money cents={-e.discountCents} /></dd></div>
                </>
              ) : null}
              <div className="flex items-baseline justify-between"><dt className="font-medium">Total TTC</dt><dd className="text-xl font-semibold"><Money cents={e.totalCents} /></dd></div>
            </dl>
          </>
        ) : (
          <EmptyState icon={PackageIcon} title="Aucune prestation" />
        )}
      </Section>
    </div>
  );
}

function Pending({ amendment: a }: { amendment: ReturnType<typeof useDossier>["d"]["amendments"][number] }) {
  const { d } = useDossier();
  const [paper, setPaper] = useState(false);
  const cancel = useSave(api.amendments.cancel);
  const remind = useSave(api.amendments.remind);
  return (
    <section aria-label="Modification en attente" className="overflow-hidden rounded-xl bg-card ring-1 ring-tone-blue/40">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 py-4">
        <div><h2 className="text-base font-semibold">Modification en attente d&apos;accord</h2><p className="text-muted-foreground">{a.number}{a.sentAt ? `, envoyée le ${shortDay(dayInParis(a.sentAt), d.today)}` : ""}</p></div>
        <div className="sm:text-right"><p className="text-xl font-semibold">{a.diffCents ? <Money cents={a.diffCents} sign /> : "Même prix"}</p><p className="text-muted-foreground">Nouveau total : {formatCents(a.after.totalCents)}</p></div>
      </div>
      <ul className="divide-y border-t">
        {a.changes.rows.map((r) => <li key={`${r.kind}${r.name}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3"><span className="min-w-0 flex-1 basis-48"><span className="block font-medium">{r.name}</span><span className="text-muted-foreground">{r.detail}{r.includes ? `. ${includesText(r.includes)}` : ""}</span></span><span className="flex items-center gap-4"><StatusBadge {...CHANGE[r.kind]} /><Money cents={r.diffCents} sign className="min-w-20 text-right" /></span></li>)}
        {a.changes.other.map((o) => <li key={o.label} className="px-5 py-3"><span className="font-medium">{o.label}</span><span className="block text-muted-foreground">{o.before} devient {o.after}</span></li>)}
      </ul>
      <div className="flex flex-wrap gap-2 border-t px-5 py-4">
        {d.client?.email ? <ActionButton pending={remind.pending} onClick={() => void remind.run({ id: a._id }, d.mailReady ? `Relance envoyée à ${d.client?.name}.` : "Relance préparée. Copiez-la dans l'onglet Suivi pour l'envoyer.")}>Relancer le client</ActionButton> : null}
        <Button variant="outline" onClick={() => setPaper(true)}>Le client a donné son accord</Button>
        {d.quote ? <Button variant="outline" asChild><a href={d.quote.portal} target="_blank" rel="noopener"><ExternalLinkIcon data-icon="inline-start" />Espace client</a></Button> : null}
        <ActionButton variant="ghost" pending={cancel.pending} onClick={() => void cancel.run({ id: a._id }, "Modification retirée.")}>Retirer la modification</ActionButton>
      </div>
      {paper ? <PaperPanel id={a._id} onClose={() => setPaper(false)} /> : null}
    </section>
  );
}
