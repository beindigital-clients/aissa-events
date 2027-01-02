"use client";

import Link from "next/link";
import { Money, Panel } from "@/components/kit";
import { shortDay } from "@shared/dates";
import { periodLabel, type Entry, type Period } from "@shared/finances";
import type { Overview } from "./screen";

type Amount = "cents" | "htCents" | "vatCents";
interface Def { title: string; text: string; now?: boolean; key?: Amount; rows: (f: Overview) => Entry[] }
/** De quoi est fait chaque chiffre : sa règle en une phrase, puis ses lignes. */
export const DETAILS = {
  encaisse: { title: "Encaissé, TTC", text: "Factures réglées, à la date du paiement. Un avoir remboursé compte en moins, une retenue sur caution en plus.", rows: (f) => f.received },
  depense: { title: "Dépensé, HT", text: "Prestataires payés et dépenses, à leur date, plus les charges fixes de chaque mois commencé.", rows: (f) => f.spent },
  ecart: { title: "Entrées moins sorties, HT", text: "Ce qui est encaissé hors taxes, moins ce qui est dépensé.", key: "htCents", rows: (f) => [...f.received, ...f.spent.map((r) => ({ ...r, cents: -r.cents, htCents: -r.htCents }))] },
  tva: { title: "TVA collectée", text: "La TVA contenue dans les sommes encaissées. Votre comptable en déduit celle de vos achats : ce montant n'est pas celui à déclarer.", key: "vatCents", rows: (f) => f.received.filter((r) => r.vatCents !== 0) },
  encaisser: { title: "À encaisser à ce jour, TTC", text: "Factures émises et prévues, pas encore réglées, quelle que soit leur date. Un avoir à rembourser compte en moins.", now: true, rows: (f) => f.toReceive },
  retard: { title: "En retard à ce jour, TTC", text: "Factures émises dont la date de paiement est passée.", now: true, rows: (f) => f.late },
  payer: { title: "À payer à ce jour, HT", text: "Commandes en cours et factures reçues, pas encore payées.", now: true, rows: (f) => f.toPay },
} satisfies Record<string, Def>;
export type DetailKey = keyof typeof DETAILS;

export function Detail({ id, f, period, onClose }: { id: DetailKey; f: Overview; period: Period; onClose: () => void }) {
  const d: Def = DETAILS[id];
  const key = d.key ?? "cents";
  const rows = d.rows(f);
  return (
    <Panel open onClose={onClose} title={d.title} description={d.text} footer={<div className="flex w-full items-baseline justify-between gap-4 text-base font-semibold"><span>{d.now ? "Total" : `Total ${periodLabel(period)}`}</span><Money cents={rows.reduce((a, r) => a + r[key], 0)} /></div>}>
      {rows.length ? (
        <ul className="-my-3 flex flex-col divide-y">
          {rows.map((r, n) => (
            <li key={`${r.id}:${n}`} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <Link href={r.href} className="rounded-sm font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{r.label}</Link>
                <p className="text-muted-foreground">{r.detail}{r.on ? `, ${d.now ? "pour le " : ""}${shortDay(r.on)}` : ""}</p>
              </div>
              <Money cents={r[key]} className="font-medium" />
            </li>
          ))}
        </ul>
      ) : <p className="text-muted-foreground">{d.now ? "Rien en attente aujourd'hui." : `Rien ${periodLabel(period)}.`}</p>}
    </Panel>
  );
}
