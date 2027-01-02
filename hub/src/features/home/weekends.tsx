import Link from "next/link";
import type { DayState, WeekendDay } from "@convex/home";
import { Section } from "@/components/kit";
import { ScrollRegion } from "@/components/ui/scroll-region";
import { capital, longDay, shortMonth } from "@shared/dates";
import { cn } from "@/lib/utils";

const STATE: Record<DayState, { name: string; box: string }> = {
  reserve: { name: "Réservé", box: "border-primary bg-primary text-primary-foreground hover:bg-primary/90" },
  option: { name: "En option", box: "border-gold bg-tone-amber-soft text-tone-amber hover:bg-gold/25" },
  demande: { name: "Demandé", box: "border-dashed border-gold bg-card text-tone-amber hover:bg-tone-amber-soft" },
  libre: { name: "Libre", box: "border-border bg-muted hover:bg-accent" },
};
const ROWS = ["Vendredi", "Samedi", "Dimanche"];

/** Douze week-ends, une colonne chacun. Une date libre ouvre un devis à cette date. */
export function Weekends({ weekends }: { weekends: (WeekendDay | null)[][] }) {
  const monthAt = (w: number): string => (weekends[w]?.find((d) => d) ?? null)?.date.slice(0, 7) ?? "";
  return (
    <Section
      title="Week-ends de l'Espace Events"
      action={<ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">{(Object.keys(STATE) as DayState[]).map((s) => <li key={s} className="flex items-center gap-2"><i aria-hidden className={cn("size-3 rounded-[3px] border", STATE[s].box)} />{STATE[s].name}</li>)}</ul>}
    >
      <ScrollRegion label="Disponibilité des douze prochains week-ends" className="relative">
        <table className="w-full min-w-[46rem] table-fixed border-separate border-spacing-1.5">
          <thead>
            <tr>
              <th className="w-20"><span className="sr-only">Jour</span></th>
              {weekends.map((_, w) => <th key={w} scope="col" className="h-6 text-left text-xs font-medium text-muted-foreground">{monthAt(w) !== monthAt(w - 1) && monthAt(w) ? shortMonth(monthAt(w)) : <span className="sr-only">{monthAt(w) ? shortMonth(monthAt(w)) : ""}</span>}</th>)}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row, n) => (
              <tr key={row}>
                <th scope="row" className="text-left text-xs font-normal text-muted-foreground">{row}</th>
                {weekends.map((days, w) => {
                  const d = days[n];
                  if (!d) return <td key={w} />;
                  const text = `${capital(longDay(d.date))}, ${STATE[d.state].name.toLowerCase()}${d.label ? ` : ${d.label}` : ". Préparer un devis à cette date"}`;
                  return <td key={w} className="p-0"><Link href={d.href} aria-label={text} title={text} className={cn("tnum grid h-10 place-items-center rounded-md border text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50", STATE[d.state].box)}>{Number(d.date.slice(8))}</Link></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </Section>
  );
}
