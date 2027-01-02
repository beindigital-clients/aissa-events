"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { Skeleton } from "@/components/ui/skeleton";
import { Page, PageHeader, Rows, Section, Stats, type StatItem } from "@/components/kit";
import { capital, dayInParis, longDay, momentLabel, relativeDay, monthName, monthOf } from "@shared/dates";
import { formatCents, rate } from "@shared/money";
import { useToday } from "@/lib/today";
import { Guide } from "./guide";
import { NextEvents } from "./next-events";
import { Todos } from "./todos";
import { Weekends } from "./weekends";

export type HomeData = FunctionReturnType<typeof api.home.today>;

export function Home() {
  const day = useToday();
  const d = useQuery(api.home.today, {});
  if (!d) {
    return (
      <Page>
        <PageHeader title="Bonjour" description={`${capital(longDay(day))}.`} />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Section flush><Rows n={6} /></Section>
      </Page>
    );
  }
  const urgent = d.todos.length;
  const line = d.guide && !urgent ? "Encore quelques réglages, et votre hub sera prêt." : urgent ? (urgent > 1 ? `${urgent} points demandent votre attention.` : "Un point demande votre attention.") : "Rien en attente.";
  return (
    <Page>
      <PageHeader title={`Bonjour ${d.name}`} description={`${capital(longDay(day))}. ${line}`} />
      {d.guide ? <Guide steps={d.guide} /> : null}
      <div className="max-lg:order-2"><Figures s={d.stats} day={day} /></div>
      {/* petit écran : une seule colonne, l'activité en dernier */}
      <div className="grid items-start gap-6 max-lg:contents lg:grid-cols-[1.75fr_1fr]">
        <div className="flex min-w-0 flex-col gap-6 max-lg:contents">
          <Todos todos={d.todos} coming={d.coming} />
          {d.activity.length ? <div className="max-lg:order-4"><Activity rows={d.activity} day={day} /></div> : null}
        </div>
        <div className="min-w-0 max-lg:order-1"><NextEvents events={d.next} day={day} /></div>
      </div>
      <div className="max-lg:order-3"><Weekends weekends={d.weekends} /></div>
    </Page>
  );
}

function Figures({ s, day }: { s: HomeData["stats"]; day: string }) {
  const month = monthName(monthOf(day)).split(" ")[0];
  const f = s.finances;
  const items: StatItem[] = [
    { label: "Demandes à traiter", value: s.fresh, note: s.oldest ? `La plus ancienne : ${relativeDay(dayInParis(s.oldest), day)}` : "Tout est répondu", href: "/demandes" },
    { label: "Devis en attente", value: formatCents(s.quotesCents), note: s.quotes ? `${s.quotes} à signer` : "Aucun devis à signer", href: "/devis" },
    ...(f ? [
    { label: `Encaissé en ${month}`, value: formatCents(f.receivedCents), note: "TTC", href: "/finances?detail=encaisse", tone: f.receivedCents > 0 ? "success" as const : "default" as const },
    { label: "À encaisser", value: formatCents(f.toReceiveCents), note: f.lateCents ? `${formatCents(f.lateCents)} en retard` : "Aucun retard", href: "/finances?detail=encaisser", tone: f.lateCents ? "danger" as const : "default" as const },
    { label: `Marge prévue en ${month}`, value: formatCents(Math.round(f.marginCents / 100) * 100), note: f.events ? `${rate(f.marginCents, f.salesHtCents)} % des ventes HT` : "Aucun événement ce mois-ci", href: "/finances#marge" },
    ] : []),
  ];
  return <Stats items={items} />;
}

function Activity({ rows, day }: { rows: HomeData["activity"]; day: string }) {
  return (
    <Section title="Activité récente" flush>
      <ul className="divide-y border-t">
        {rows.map((a) => (
          <li key={a._id} className="relative flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-5 py-3 has-[a:hover]:bg-muted/50">
            {a.href ? <Link href={a.href} className="min-w-0 outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">{a.text}</Link> : <span className="min-w-0">{a.text}</span>}
            <span className="text-xs whitespace-nowrap text-muted-foreground">{momentLabel(a.at, day)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
