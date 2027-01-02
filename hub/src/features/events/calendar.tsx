"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { BanIcon, CalendarPlusIcon, ChevronLeftIcon, ChevronRightIcon, FileTextIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { CalendarItem } from "@convex/events";
import { Rows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { addDays, addMonths, capital, daysInMonth, frenchTime, longDay, monthName, monthOf, weekday, type Day } from "@shared/dates";
import { useAddress } from "./address";

const WEEK = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const isMonth = (m: string | null): m is string => !!m && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m);
const weekend = (d: Day): boolean => weekday(d) === 0 || weekday(d) === 6;

const LOOK = {
  confirme: { label: "Confirmé", chip: "bg-tone-green-soft text-tone-green" },
  option: { label: "En option", chip: "border-dashed border-tone-amber/50 bg-tone-amber-soft text-tone-amber" },
  visite: { label: "Visite", chip: "bg-tone-blue-soft text-tone-blue" },
  ailleurs: { label: "Dans un autre lieu", chip: "bg-accent text-accent-foreground" },
  bloque: { label: "Date bloquée", chip: "bg-tone-gray text-white" },
  termine: { label: "Terminé", chip: "bg-tone-gray-soft text-tone-gray" },
} as const;
type Look = keyof typeof LOOK;
const lookOf = (e: CalendarItem): Look => (e.kind === "visite" ? "visite" : e.kind === "blocage" ? "bloque" : e.status === "termine" ? "termine" : e.status === "option" ? "option" : e.venue === "exterieur" ? "ailleurs" : "confirme");

const takes = (e: CalendarItem): boolean => e.kind !== "visite" && e.venue === "espace";

export function Calendar() {
  const today = useToday();
  const address = useAddress();
  const asked = address.get("mois");
  const month = isMonth(asked) ? asked : monthOf(today);
  const items = useQuery(api.events.month, { month });
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const byDay = new Map<Day, CalendarItem[]>();
  for (const e of items ?? []) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const free = (d: Day): boolean => !!items && d >= today && !(byDay.get(d) ?? []).some(takes);
  const freeDays = days.filter((d) => weekend(d) && free(d)).length;

  /** Le jour à reprendre au clavier après un changement de mois. */
  const wanted = useRef<Day | null>(null);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (!wanted.current) return;
    const cell = table.current?.querySelector<HTMLButtonElement>(`[data-day="${wanted.current}"]`);
    if (cell) {
      wanted.current = null;
      cell.focus();
    }
  });
  const show = (m: string) => address.push({ mois: m === monthOf(today) ? null : m });
  const focusDay = (d: Day) => {
    const cell = table.current?.querySelector<HTMLButtonElement>(`[data-day="${d}"]`);
    if (cell) return cell.focus();
    wanted.current = d;
    address.replace({ mois: monthOf(d) === monthOf(today) ? null : monthOf(d) });
  };
  const onKey = (e: KeyboardEvent, d: Day) => {
    const fromMonday = (weekday(d) + 6) % 7;
    const inMonth = (n: number): Day => {
      const m = addMonths(monthOf(d), n);
      return `${m}-${String(Math.min(Number(d.slice(8)), daysInMonth(m))).padStart(2, "0")}`;
    };
    const to = { ArrowLeft: () => addDays(d, -1), ArrowRight: () => addDays(d, 1), ArrowUp: () => addDays(d, -7), ArrowDown: () => addDays(d, 7), Home: () => addDays(d, -fromMonday), End: () => addDays(d, 6 - fromMonday), PageUp: () => inMonth(-1), PageDown: () => inMonth(1) }[e.key];
    if (!to) return;
    e.preventDefault();
    focusDay(to());
  };
  const tabStop = monthOf(today) === month ? today : days[0];

  const lead = (weekday(days[0]) + 6) % 7;
  const cells: (Day | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const listed = days.filter((d) => byDay.has(d) || d === today || (weekend(d) && free(d)));

  return (
    <section aria-label="Calendrier" className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold" aria-live="polite">{capital(monthName(month))}</h2>
          <p className="min-h-[1lh] text-muted-foreground">{items && month >= monthOf(today) ? (freeDays === 0 ? "Aucun jour de week-end libre à l'Espace Events" : freeDays === 1 ? "Un jour de week-end libre à l'Espace Events" : `${freeDays} jours de week-end libres à l'Espace Events`) : null}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Mois précédent" onClick={() => show(addMonths(month, -1))}><ChevronLeftIcon /></Button>
          <Button variant="outline" onClick={() => show(monthOf(today))} disabled={month === monthOf(today)}>Aujourd&apos;hui</Button>
          <Button variant="outline" size="icon" aria-label="Mois suivant" onClick={() => show(addMonths(month, 1))}><ChevronRightIcon /></Button>
        </div>
      </div>

      <table ref={table} className="w-full table-fixed border-t max-lg:hidden">
        <caption className="sr-only">Les flèches du clavier passent d&apos;un jour à l&apos;autre, Entrée ouvre le jour.</caption>
        <thead>
          <tr className="border-b">{WEEK.map((w) => <th key={w} scope="col" className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">{w}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week, n) => (
            <tr key={n} className="divide-x border-b last:border-0">
              {week.map((d, i) =>
                d ? (
                  <td key={d} className={cn("h-28 p-1.5 align-top", d < today && "bg-muted/40")}>
                    <div className="flex items-center justify-between gap-1">
                      <DayMenu day={d} today={today} items={byDay.get(d) ?? []}>
                        <button type="button" data-day={d} tabIndex={d === tabStop ? 0 : -1} onKeyDown={(e) => onKey(e, d)} aria-label={`${longDay(d)}${d === today ? ", aujourd'hui" : ""}`} className="grid size-10 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted">
                          <span className={cn("tnum grid size-7 place-items-center rounded-full", d === today ? "bg-primary font-semibold text-primary-foreground" : d < today && "text-muted-foreground")}>{Number(d.slice(8))}</span>
                        </button>
                      </DayMenu>
                      {weekend(d) && free(d) ? <span className="pr-1.5 text-xs font-medium text-tone-green">Libre</span> : null}
                    </div>
                    <div className="mt-0.5 flex flex-col gap-1">{(byDay.get(d) ?? []).map((e) => <Chip key={e._id} item={e} />)}</div>
                  </td>
                ) : (
                  <td key={i} className="bg-muted/40" />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="border-t lg:hidden">
        {!items ? (
          <Rows n={4} />
        ) : listed.length === 0 ? (
          <p className="px-5 py-10 text-center text-muted-foreground">Aucun événement en {monthName(month)}.</p>
        ) : (
          <ul className="divide-y">
            {listed.map((d) => (
              <li key={d} className="flex items-start gap-3 px-3 py-2.5 sm:px-5">
                <DayMenu day={d} today={today} items={byDay.get(d) ?? []}>
                  <button type="button" aria-label={`${longDay(d)}${d === today ? ", aujourd'hui" : ""}`} className={cn("flex min-h-12 w-14 shrink-0 flex-col items-center justify-center rounded-md py-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50", d === today ? "bg-primary text-primary-foreground" : "bg-muted")}>
                    <span className="text-xs">{WEEK[(weekday(d) + 6) % 7].slice(0, 3)}</span>
                    <span className="tnum text-base leading-tight font-semibold">{Number(d.slice(8))}</span>
                  </button>
                </DayMenu>
                <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-1.5">
                  {(byDay.get(d) ?? []).map((e) => <Chip key={e._id} item={e} wide />)}
                  {(byDay.get(d) ?? []).length === 0 ? <span className={weekend(d) ? "font-medium text-tone-green" : "text-muted-foreground"}>{weekend(d) ? "Libre" : "Rien de prévu aujourd'hui"}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ul aria-label="Légende" className="flex flex-wrap gap-x-5 gap-y-2 border-t px-5 py-3 text-xs text-muted-foreground">
        {(["confirme", "option", "visite", "ailleurs", "bloque", "termine"] as const).map((k) => (
          <li key={k} className="flex items-center gap-2"><span aria-hidden className={cn("size-3.5 rounded-sm border border-transparent", LOOK[k].chip)} />{LOOK[k].label}</li>
        ))}
      </ul>
    </section>
  );
}

function Chip({ item: e, wide }: { item: CalendarItem; wide?: boolean }) {
  const look = LOOK[lookOf(e)];
  const time = e.startTime ? frenchTime(e.startTime) : "";
  return (
    <Link
      href={e.kind === "evenement" ? `/evenements/${e._id}` : `/evenements?mois=${monthOf(e.date)}&fiche=${e._id}`}
      aria-label={`${e.name}, ${look.label.toLowerCase()}, ${longDay(e.date)}${time ? `, ${time}` : ""}`}
      className={cn("block rounded-md border border-transparent px-2 py-1.5 text-xs leading-snug font-medium outline-none transition-[filter] hover:brightness-95 focus-visible:ring-3 focus-visible:ring-ring/50", look.chip, wide && "px-3 py-2 text-sm")}
    >
      <span className="line-clamp-2 break-words">{e.name}</span>
      {wide || time ? <span className="tnum block font-normal">{wide ? [time, look.label, e.guests && e.kind === "evenement" ? `${e.guests} invités` : ""].filter(Boolean).join(", ") : time}</span> : null}
    </Link>
  );
}

/** Ce qu'on peut faire d'un jour : voir s'il est libre, y placer une visite, le bloquer, ou partir d'un devis. */
function DayMenu({ day, today, items, children }: { day: Day; today: Day; items: CalendarItem[]; children: ReactNode }) {
  const address = useAddress();
  const past = day < today;
  const taken = items.filter(takes);
  const firm = taken.filter((e) => e.status !== "option");
  const state = past ? "Ce jour est passé." : firm.some((e) => e.kind === "blocage") ? "Vous avez bloqué cette date." : firm.length ? "L'Espace Events est réservé." : taken.length ? "L'Espace Events est en option." : "L'Espace Events est libre.";
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-3 p-4">
        <div>
          <p className="font-medium">{capital(longDay(day))}</p>
          <p className="text-muted-foreground">{state}</p>
        </div>
        {past ? null : (
          <div className="flex flex-col gap-2">
            <Button variant="outline" className="justify-start" onClick={() => address.push({ nouveau: "visite", jour: day })}><CalendarPlusIcon data-icon="inline-start" />Prévoir une visite</Button>
            {firm.length ? null : <Button variant="outline" className="justify-start" asChild><Link href={`/devis/nouveau?date=${day}`}><FileTextIcon data-icon="inline-start" />Préparer un devis</Link></Button>}
            {firm.length ? null : <Button variant="outline" className="justify-start" onClick={() => address.push({ nouveau: "blocage", jour: day })}><BanIcon data-icon="inline-start" />Bloquer cette date</Button>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
