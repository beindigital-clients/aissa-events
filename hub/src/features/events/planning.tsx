"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { CalendarRangeIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { EmptyState, Rows, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { addDays, addMonths, capital, daysBetween, longDay, monthOf, shortMonth, type Day } from "@shared/dates";
import { EVENT_STATUS } from "@shared/labels";

/** « J-40 », « Jour J », « J+16 ». */
export const countdown = (left: number): string => (left === 0 ? "Jour J" : left > 0 ? `J-${left}` : `J+${-left}`);
const GRID = "xl:grid-cols-[minmax(13rem,1.1fr)_minmax(20rem,2fr)_minmax(15rem,1.2fr)]";

/** À venir : où en est la préparation, et le prochain geste utile pour chaque événement. */
export function Planning() {
  const today = useToday();
  const rows = useQuery(api.events.planning, {});
  if (!rows) return <section className="rounded-xl bg-card ring-1 ring-border"><Rows /></section>;
  if (!rows.length)
    return (
      <section className="rounded-xl bg-card ring-1 ring-border">
        <EmptyState icon={CalendarRangeIcon} title="Aucun événement à venir" text="Un événement apparaît ici dès que son devis est envoyé au client." action={<Button asChild><Link href="/devis/nouveau">Préparer un devis</Link></Button>} />
      </section>
    );
  const first: Day = `${monthOf(today)}-01`;
  const last = monthOf(rows[rows.length - 1].date);
  const shown = Math.min(12, Math.max(4, Number(last.slice(0, 4)) * 12 + Number(last.slice(5)) - (Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7))) + 1));
  const months = Array.from({ length: shown }, (_, i) => addMonths(monthOf(today), i));
  const end = addDays(`${addMonths(monthOf(today), shown)}-01`, -1);
  const span = daysBetween(first, end);
  /** Position d'un jour sur la frise, en pourcentage. */
  const at = (d: Day): number => Math.min(100, Math.max(0, (daysBetween(first, d) / span) * 100));

  return (
    <div className="flex flex-col gap-3">
      <section aria-label="Événements à venir" className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
        <div aria-hidden className={cn("hidden border-b text-xs font-medium text-muted-foreground xl:grid", GRID)}>
          <span className="px-5 py-2.5">Événement</span>
          <span className="relative">{months.map((m) => <span key={m} style={{ left: `${at(`${m}-01`)}%` }} className="absolute inset-y-0 flex items-center border-l pl-2">{shown > 8 ? shortMonth(m).slice(0, 4) : shortMonth(m)}</span>)}</span>
          <span className="px-5 py-2.5">À faire ensuite</span>
        </div>
        <ul className="divide-y">
          {rows.map((e) => {
            const left = daysBetween(today, e.date);
            const ratio = e.steps ? e.done / e.steps : 0;
            const from = at(e.startOn < first ? first : e.startOn);
            const to = at(e.date);
            return (
              <li key={e._id}>
                <Link href={`/evenements/${e._id}`} className={cn("grid items-center gap-y-3 py-4 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset md:max-xl:grid-cols-2 xl:gap-y-0 xl:py-0", GRID)}>
                  <span className="flex min-w-0 flex-col gap-0.5 px-5 xl:py-4">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{e.name}</span>
                      {e.status === "option" ? <StatusBadge {...EVENT_STATUS.option} /> : null}
                    </span>
                    <span className="text-muted-foreground">{capital(longDay(e.date, e.date.slice(0, 4) !== today.slice(0, 4)))}<span className="tnum xl:hidden">, {countdown(left)}</span></span>
                    {e.steps ? (
                      <span className="mt-2 flex items-center gap-3 xl:hidden">
                        <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent"><span className="block h-full rounded-full bg-chart-1" style={{ width: `${ratio * 100}%` }} /></span>
                        <span className="tnum text-xs text-muted-foreground">{e.done} sur {e.steps} étapes</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="relative hidden self-stretch xl:block">
                    {months.map((m) => <span key={m} aria-hidden style={{ left: `${at(`${m}-01`)}%` }} className="absolute inset-y-0 border-l border-border/60" />)}
                    <span aria-hidden style={{ left: `${at(today)}%` }} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-tone-copper/70" />
                    <span aria-hidden style={{ left: `${from}%`, width: `${Math.max(0.8, to - from)}%` }} className={cn("absolute top-1/2 h-6 -translate-y-1/2 overflow-hidden rounded-sm", e.status === "option" ? "bg-tone-amber-soft" : "bg-accent")}>
                      <span className="absolute inset-y-0 left-0 bg-chart-1/40" style={{ width: `${ratio * 100}%` }} />
                      <span className={cn("absolute inset-y-0 right-0 w-1", e.status === "option" ? "bg-tone-amber" : "bg-primary")} />
                    </span>
                    <span style={to > 82 ? { right: `${100 - from}%` } : { left: `${to}%` }} className="tnum absolute top-1/2 flex -translate-y-1/2 flex-col px-2 text-xs whitespace-nowrap">
                      <span className="font-medium">{countdown(left)}</span>
                      {e.steps ? <span className="text-muted-foreground">{e.done} sur {e.steps}<span className="sr-only"> étapes faites</span></span> : null}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5 px-5 xl:py-4">
                    {e.next ? (
                      <>
                        <span className={cn("font-medium", e.next.urgent && "text-tone-copper")}>{e.next.title}</span>
                        <span className="text-muted-foreground">{e.more ? `et ${e.more} ${e.more > 1 ? "autres points" : "autre point"}` : e.next.detail}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Rien d&apos;urgent</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="hidden text-xs text-muted-foreground xl:block">La barre montre la période de préparation, la partie foncée ce qui est terminé. Le trait orange marque aujourd&apos;hui.</p>
    </div>
  );
}
