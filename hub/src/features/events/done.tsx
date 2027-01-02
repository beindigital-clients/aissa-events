"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ArchiveIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { EmptyState, Money, Rows, Section, StatusBadge } from "@/components/kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { capital, longDay } from "@shared/dates";
import { rate } from "@shared/money";

export function Done() {
  const today = useToday();
  const data = useQuery(api.events.done, {});
  if (!data) return <section className="rounded-xl bg-card ring-1 ring-border"><Rows n={4} /></section>;
  // l'équipe voit ce qui reste à finir, pas les marges
  const admin = data.finished.some((e) => e.margin);
  const day = (d: string) => capital(longDay(d, d.slice(0, 4) !== today.slice(0, 4)));
  return (
    <>
      <section aria-label="Événements terminés" className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
        {data.finished.length === 0 ? (
          <EmptyState icon={ArchiveIcon} title="Aucun événement terminé" text="Le lendemain d'un événement, son dossier passe ici." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Événement</TableHead>
                {admin ? (
                  <>
                    <TableHead className="text-right max-md:hidden">Marge prévue</TableHead>
                    <TableHead className="text-right">Marge réelle</TableHead>
                    <TableHead className="text-right max-md:hidden">Écart</TableHead>
                  </>
                ) : null}
                <TableHead className="max-md:hidden">Dossier</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.finished.map((e) => {
                const m = e.margin;
                const gap = m ? m.realCents - m.plannedCents : 0;
                const state = e.left ? <StatusBadge tone="warning" label={e.left > 1 ? `${e.left} points à finir` : "1 point à finir"} /> : <StatusBadge tone="success" label={e.reviewed ? "Bilan conclu" : "Complet"} />;
                return (
                  <TableRow key={e._id} className="relative">
                    <TableCell className="whitespace-normal">
                      <Link href={`/evenements/${e._id}${m && e.reviewed ? "?onglet=finances" : ""}`} className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">{e.name}</Link>
                      <p className="text-muted-foreground">{day(e.date)}</p>
                      <div className="mt-1.5 md:hidden">{state}</div>
                    </TableCell>
                    {m ? (
                      <>
                        <TableCell className="text-right max-md:hidden"><Money cents={m.plannedCents} /></TableCell>
                        <TableCell className="text-right align-top md:align-middle">
                          <Money cents={m.realCents} className="font-medium" />
                          <p className="text-xs text-muted-foreground">{m.waiting ? "provisoire" : `${rate(m.realCents, m.salesHtCents)} % des ventes`}</p>
                          {gap !== 0 ? <p className={cn("text-xs md:hidden", gap < 0 ? "text-tone-copper" : "text-tone-green")}><Money cents={gap} sign /> que prévu</p> : null}
                        </TableCell>
                        <TableCell className={cn("text-right max-md:hidden", gap < 0 ? "text-tone-copper" : gap > 0 ? "text-tone-green" : "text-muted-foreground")}><Money cents={gap} sign /></TableCell>
                      </>
                    ) : null}
                    <TableCell className="max-md:hidden">{state}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
      {data.cancelled.length ? (
        <Section title="Annulés" flush>
          <ul className="divide-y border-t">
            {data.cancelled.map((e) => (
              <li key={e._id}>
                <Link href={`/evenements/${e._id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3 outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                  <span className="min-w-0"><span className="block font-medium">{e.name}</span><span className="text-muted-foreground">{day(e.date)}</span></span>
                  {e.reason ? <span className="text-muted-foreground">{e.reason}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
