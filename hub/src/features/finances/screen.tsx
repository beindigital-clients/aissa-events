"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionButton, Choice, Money, Page, PageHeader, Rows, Section, Stats } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { errorText } from "@/lib/save";
import { useToday } from "@/lib/today";
import { capital, monthOf } from "@shared/dates";
import { isMonth, isPeriod, periodLabel, periodName, shiftPeriod, toCsv, type Period } from "@shared/finances";
import { formatCents } from "@shared/money";
import { DETAILS, Detail, type DetailKey } from "./detail";
import { Expenses } from "./expenses";
import { Flow } from "./flow";
import { Margins } from "./margins";

export type Overview = FunctionReturnType<typeof api.finances.overview>;

export function FinancesScreen() {
  const day = useToday();
  const at = useAddress();
  const now = monthOf(day);
  const asked = at.get("periode");
  const period: Period = isPeriod(asked) ? asked : now;
  const fresh = useQuery(api.finances.overview, { period });
  // en changeant de mois, les chiffres précédents restent affichés le temps de lire les nouveaux
  const [last, setLast] = useState<{ period: Period; data: Overview } | null>(null);
  if (fresh && last?.data !== fresh) setLast({ period, data: fresh });
  const shown = last;
  const go = (p: Period) => at.push({ periode: p === now ? null : p });
  const key = at.get("detail");
  const detail = key && key in DETAILS ? (key as DetailKey) : null;

  const scrolled = useRef(false);
  const ready = shown !== null;
  useEffect(() => {
    if (!ready || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  return (
    <Page>
      <PageHeader title="Finances" description="Calculées à partir des factures, des commandes et des dépenses." actions={<Export period={period} />} />
      <div className="flex flex-wrap items-center gap-3">
        <Choice label="Durée" value={isMonth(period) ? "mois" : "annee"} onChange={(v) => go(v === "annee" ? period.slice(0, 4) : period === now.slice(0, 4) ? now : `${period}-01`)} options={[{ value: "mois", label: "Mois" }, { value: "annee", label: "Année" }]} />
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label={isMonth(period) ? "Mois précédent" : "Année précédente"} onClick={() => go(shiftPeriod(period, -1))}><ChevronLeftIcon /></Button>
          <h2 aria-live="polite" className="min-w-36 text-center text-base font-semibold">{capital(isMonth(period) ? periodName(period) : period)}</h2>
          <Button variant="ghost" size="icon" aria-label={isMonth(period) ? "Mois suivant" : "Année suivante"} onClick={() => go(shiftPeriod(period, 1))}><ChevronRightIcon /></Button>
        </div>
        {period !== now && period !== now.slice(0, 4) ? <Button variant="outline" onClick={() => go(isMonth(period) ? now : now.slice(0, 4))}>{isMonth(period) ? "Ce mois-ci" : "Cette année"}</Button> : null}
      </div>
      {shown ? <Body f={shown.data} period={shown.period} day={day} onPeriod={go} /> : <><Skeleton className="h-28 w-full rounded-xl" /><Section flush><Rows /></Section></>}
      {detail && shown ? <Detail id={detail} f={shown.data} period={shown.period} onClose={() => at.replace({ detail: null })} /> : null}
    </Page>
  );
}

function Body({ f, period, day, onPeriod }: { f: Overview; period: Period; day: string; onPeriod: (p: Period) => void }) {
  const at = useAddress();
  const href = (detail: DetailKey) => `/finances?${new URLSearchParams({ ...(at.get("periode") ? { periode: period } : {}), detail })}`;
  const gap = f.receivedHtCents - f.spentCents;
  const noVat = f.vatMode === "franchise" && f.vatCents === 0;
  const fixed = f.fixed.filter((x) => x.monthlyCents > 0);
  return (
    <>
      <div className="flex flex-col gap-3">
        <Stats
          items={[
            { label: "Encaissé, TTC", value: formatCents(f.receivedCents), note: `${formatCents(f.receivedHtCents)} hors taxes`, href: href("encaisse") },
            { label: "Dépensé, HT", value: formatCents(f.spentCents), note: "Prestataires, dépenses, charges", href: href("depense") },
            { label: "Entrées moins sorties, HT", value: formatCents(gap, { sign: true }), note: capital(periodLabel(period)), href: href("ecart"), tone: gap > 0 ? "success" : gap < 0 ? "danger" : "default" },
            { label: "TVA collectée", value: formatCents(f.vatCents), note: noVat ? "Franchise de TVA" : "À titre indicatif", href: href("tva") },
          ]}
        />
        <Stats
          items={[
            { label: "À encaisser à ce jour, TTC", value: formatCents(f.toReceiveCents), note: f.plannedCents ? `dont ${formatCents(f.plannedCents)} pas encore facturés` : f.toReceive.length ? "Factures émises" : "Tout est réglé", href: href("encaisser") },
            { label: "En retard à ce jour, TTC", value: formatCents(f.lateCents), note: f.late.length ? (f.late.length > 1 ? `${f.late.length} factures` : "1 facture") : "Aucun retard", href: href("retard"), tone: f.lateCents ? "danger" : "default" },
            { label: "À payer à ce jour, HT", value: formatCents(f.toPayCents), note: f.billedCents ? `dont ${formatCents(f.billedCents)} de factures reçues` : f.toPay.length ? "Commandes en cours" : "Rien à payer", href: href("payer") },
          ]}
        />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[2fr_1fr]">
        <Flow bars={f.bars} period={period} day={day} onPeriod={onPeriod} />
        <Section title="Charges fixes, HT">
          {fixed.length ? (
            <dl className="flex flex-col divide-y">
              {fixed.map((x, n) => <div key={n} className="flex justify-between gap-4 py-2.5 first:pt-0"><dt className="min-w-0 text-muted-foreground">{x.label}</dt><dd><Money cents={x.monthlyCents} /></dd></div>)}
              <div className="flex justify-between gap-4 pt-2.5 font-semibold"><dt>Total par mois</dt><dd><Money cents={fixed.reduce((a, x) => a + x.monthlyCents, 0)} /></dd></div>
            </dl>
          ) : <p className="text-muted-foreground">Loyer, assurance, énergie : indiquez-les une fois, ils comptent ensuite chaque mois.</p>}
          <Button asChild variant="outline" className="mt-4"><Link href="/reglages?section=charges">{fixed.length ? "Modifier les charges" : "Indiquer mes charges"}</Link></Button>
        </Section>
      </div>
      <Margins rows={f.margins} period={period} />
      <Expenses rows={f.expenses} period={period} day={day} franchise={f.vatMode === "franchise"} />
    </>
  );
}

function Export({ period }: { period: Period }) {
  const convex = useConvex();
  const [pending, setPending] = useState(false);
  const run = async () => {
    setPending(true);
    try {
      const rows = await convex.query(api.finances.exportRows, { period });
      if (rows.length < 2) {
        toast(`Aucune facture ni dépense ${periodLabel(period)} : rien à exporter.`);
        return;
      }
      const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `aissa-events-comptabilite-${period}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(`Fichier téléchargé : ${rows.length - 1} ${rows.length > 2 ? "lignes" : "ligne"}, ${isMonth(period) ? periodName(period) : `année ${period}`}.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setPending(false);
    }
  };
  return <ActionButton variant="outline" icon={DownloadIcon} pending={pending} onClick={() => void run()}>Exporter pour le comptable</ActionButton>;
}
