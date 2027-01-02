import Link from "next/link";
import type { MarginRow } from "@convex/finances";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Money, Section } from "@/components/kit";
import { capital, shortDay } from "@shared/dates";
import { periodLabel, type Period } from "@shared/finances";
import { rate } from "@shared/money";
import { cn } from "@/lib/utils";

const share = (r: { realMarginCents: number; salesHtCents: number }): string => (r.salesHtCents > 0 ? `${rate(r.realMarginCents, r.salesHtCents)} %` : "");

/** Marge prévue à la signature et marge réelle, événement par événement. Les charges fixes de l'entreprise n'y sont pas. */
export function Margins({ rows, period }: { rows: MarginRow[]; period: Period }) {
  const counted = rows.filter((r) => r.counted);
  const sum = (k: "salesHtCents" | "vendorsCents" | "otherCents" | "realMarginCents") => counted.reduce((a, r) => a + r[k], 0);
  const planned = counted.reduce((a, r) => a + (r.plannedMarginCents ?? 0), 0);
  return (
    <div id="marge" className="scroll-mt-20">
      <Section title="Marge par événement, HT" description={rows.length ? "À la date de l'événement, avant vos charges fixes. Tant qu'une facture manque, le montant commandé est utilisé." : undefined} flush={rows.length > 0}>
        {rows.length ? (
          <Table className="border-t">
            <TableHeader>
              <TableRow>
                <TableHead>Événement</TableHead>
                {["Vente", "Prestataires", "Lieu et matériel", "Marge prévue", "Marge réelle", "Part"].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r._id} className={cn(!r.counted && "text-muted-foreground")}>
                  <TableCell className="min-w-56">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`/evenements/${r._id}?onglet=finances`} className="rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{r.name}</Link>
                      {r.status === "option" ? <Badge variant="warning">Devis non signé</Badge> : r.status === "annule" ? <Badge variant="neutral">Annulé</Badge> : null}
                    </div>
                    <span className="text-muted-foreground">{capital(shortDay(r.date))}{r.waiting && r.counted ? `, ${r.waiting > 1 ? `${r.waiting} factures attendues` : "1 facture attendue"}` : ""}</span>
                  </TableCell>
                  <TableCell className="text-right"><Money cents={r.salesHtCents} /></TableCell>
                  <TableCell className="text-right"><Money cents={r.vendorsCents} /></TableCell>
                  <TableCell className="text-right"><Money cents={r.otherCents} /></TableCell>
                  <TableCell className="text-right">{r.plannedMarginCents === null ? <span className="text-muted-foreground">Sans objet</span> : <Money cents={r.plannedMarginCents} />}</TableCell>
                  <TableCell className="text-right"><Money cents={r.realMarginCents} className={cn("font-semibold", r.counted && r.realMarginCents < 0 && "text-tone-copper")} /></TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap">{share(r)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            {counted.length > 1 ? (
              <TableFooter>
                <TableRow>
                  <TableCell>Total{counted.length < rows.length ? ", devis signés" : ""}</TableCell>
                  <TableCell className="text-right"><Money cents={sum("salesHtCents")} /></TableCell>
                  <TableCell className="text-right"><Money cents={sum("vendorsCents")} /></TableCell>
                  <TableCell className="text-right"><Money cents={sum("otherCents")} /></TableCell>
                  <TableCell className="text-right"><Money cents={planned} /></TableCell>
                  <TableCell className="text-right"><Money cents={sum("realMarginCents")} /></TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap">{share({ realMarginCents: sum("realMarginCents"), salesHtCents: sum("salesHtCents") })}</TableCell>
                </TableRow>
              </TableFooter>
            ) : null}
          </Table>
        ) : <p className="text-muted-foreground">Aucun événement {periodLabel(period)}.</p>}
      </Section>
    </div>
  );
}
