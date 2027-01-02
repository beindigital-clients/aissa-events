"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Choice, Money, Section } from "@/components/kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { capital, monthName, monthOf, shortMonth } from "@shared/dates";
import { isMonth, type Bar as Month, type Period } from "@shared/finances";
import { formatCents } from "@shared/money";
import { cn } from "@/lib/utils";

const SERIES = [
  { key: "inCents", name: "Entrées", stack: "in", color: "var(--chart-1)", opacity: 1, swatch: "bg-chart-1" },
  { key: "inPlannedCents", name: "Entrées prévues", stack: "in", color: "var(--chart-1)", opacity: 0.35, swatch: "bg-chart-1/35" },
  { key: "outCents", name: "Sorties", stack: "out", color: "var(--chart-2)", opacity: 1, swatch: "bg-chart-2" },
  { key: "outPlannedCents", name: "Sorties prévues", stack: "out", color: "var(--chart-2)", opacity: 0.35, swatch: "bg-chart-2/35" },
] as const;
const net = (b: Month): number => b.inCents + b.inPlannedCents - b.outCents - b.outPlannedCents;
const tick = (cents: number): string => formatCents(cents);

/** Entrées et sorties mois par mois. Le tableau dit la même chose sans couleur ni survol. */
export function Flow({ bars, period, day, onPeriod }: { bars: Month[]; period: Period; day: string; onPeriod: (p: Period) => void }) {
  const [view, setView] = useState<"graphique" | "tableau">("graphique");
  const empty = bars.every((b) => SERIES.every((s) => b[s.key] === 0));
  const planned = bars.some((b) => b.inPlannedCents || b.outPlannedCents);
  const series = SERIES.filter((s) => planned || !s.key.includes("Planned"));
  return (
    <Section
      title="Entrées et sorties, HT"
      description={planned ? "Les barres claires montrent ce qui est prévu, d'après vos factures, vos commandes et vos charges." : undefined}
      action={<Choice label="Présentation" value={view} onChange={setView} options={[{ value: "graphique", label: "Graphique" }, { value: "tableau", label: "Tableau" }]} />}
      flush={view === "tableau"}
      className="min-w-0"
    >
      {view === "tableau" ? (
        <Table className="border-t">
          <TableHeader><TableRow><TableHead>Mois</TableHead>{series.map((s) => <TableHead key={s.key} className="text-right">{s.name}</TableHead>)}<TableHead className="text-right">Différence</TableHead></TableRow></TableHeader>
          <TableBody>
            {bars.map((b) => (
              <TableRow key={b.month} className={cn(b.month === period && "bg-accent/50")}>
                <TableCell className="whitespace-nowrap"><Button variant="link" className="h-auto p-0" onClick={() => onPeriod(b.month)}>{capital(monthName(b.month))}</Button></TableCell>
                {series.map((s) => <TableCell key={s.key} className="text-right"><Money cents={b[s.key]} /></TableCell>)}
                <TableCell className="text-right font-medium"><Money cents={net(b)} sign /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : empty ? (
        <p className="grid h-60 place-items-center text-center text-muted-foreground">Aucune entrée ni sortie sur ces mois.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">{series.map((s) => <li key={s.key} className="flex items-center gap-2"><i aria-hidden className={cn("size-3 rounded-[3px]", s.swatch)} />{s.name}</li>)}</ul>
          <div className="h-64 w-full" role="img" aria-label={`Graphique des entrées et sorties hors taxes, de ${monthName(bars[0].month)} à ${monthName(bars.at(-1)!.month)}. Le bouton Tableau donne les montants.`}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 256 }}>
              <BarChart data={bars} stackOffset="sign" barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false} onClick={(s) => { const m = s?.activeLabel; if (typeof m === "string") onPeriod(m); }} className="cursor-pointer">
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={4} tick={({ x, y, payload }: { x?: string | number; y?: string | number; payload?: { value: string } }) => { const m = payload?.value ?? ""; const on = isMonth(period) ? m === period : m === monthOf(day); return <text x={x} y={Number(y) + 12} textAnchor="middle" className={cn("text-xs", on ? "fill-foreground font-semibold" : "fill-muted-foreground")}>{m ? shortMonth(m) : ""}</text>; }} />
                <YAxis tickFormatter={tick} tickLine={false} axisLine={false} width={68} tick={{ fill: "var(--muted-foreground)", fontSize: "0.75rem" }} />
                <ReferenceLine y={0} stroke="var(--control)" />
                <Tooltip cursor={{ fill: "var(--muted)" }} isAnimationActive={false} content={({ active, label }) => (active ? <Tip b={bars.find((b) => b.month === label)} /> : null)} />
                {SERIES.map((s) => (
                  <Bar key={s.key} dataKey={s.key} stackId={s.stack} fill={s.color} fillOpacity={s.opacity} maxBarSize={24} isAnimationActive={false}>
                    {/* seul le bout de la pile est arrondi */}
                    {bars.map((b) => { const top = s.key.includes("Planned") || !b[s.key === "inCents" ? "inPlannedCents" : "outPlannedCents"]; return <Cell key={b.month} {...(top ? { radius: [4, 4, 0, 0] as unknown as number } : {})} />; })}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Section>
  );
}

function Tip({ b }: { b: Month | undefined }) {
  if (!b) return null;
  return (
    <div className="flex min-w-52 flex-col gap-1.5 rounded-lg border bg-popover p-3 text-sm shadow-md">
      <p className="font-semibold">{capital(monthName(b.month))}</p>
      {SERIES.filter((s) => b[s.key] !== 0).map((s) => <p key={s.key} className="flex items-center justify-between gap-6"><span className="flex items-center gap-2 text-muted-foreground"><i aria-hidden className={cn("size-2.5 rounded-[3px]", s.swatch)} />{s.name}</span><Money cents={b[s.key]} /></p>)}
      <p className="flex justify-between gap-6 border-t pt-1.5 font-medium"><span>Différence</span><Money cents={net(b)} sign /></p>
    </div>
  );
}
