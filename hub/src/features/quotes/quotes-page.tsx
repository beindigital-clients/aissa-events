"use client";

/** Devis et factures : deux listes, un même écran. La vue, le filtre et la fiche ouverte sont dans l'adresse. */
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { BellIcon, EyeIcon, FileTextIcon, PlusIcon, ReceiptTextIcon, SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { InvoiceRow } from "@convex/invoices";
import type { QuoteRow, QuoteState } from "@convex/quotes";
import { ActionButton, Choice, EmptyState, Money, Page, PageHeader, Pick, Rows, SearchField, Section, StatusBadge, Stats, matches } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { plural, rowLink, useAddress, useKept } from "@/features/catalog/pieces";
import { InvoicePanel } from "@/features/invoices/invoice-panel";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { capital, dayInParis, isDay, relativeDay, shortDay } from "@shared/dates";
import { INVOICE_KIND, invoiceLabel } from "@shared/labels";
import { formatCents } from "@shared/money";
import { QuotePanel, STATE } from "./quote-panel";

type View = "devis" | "factures";
export function QuotesPage() {
  const at = useAddress();
  const view: View = at.get("vue") === "factures" ? "factures" : "devis";
  const fiche = at.get("fiche");
  const totals = useQuery(api.quotes.totals, {});
  const quote = useKept(view === "devis" ? fiche : null);
  const invoice = useKept(view === "factures" ? fiche : null);
  const close = () => at.set({ fiche: null }, "replace");
  return (
    <Page>
      <PageHeader title="Devis et factures" actions={<Button asChild><Link href="/devis/nouveau"><PlusIcon data-icon="inline-start" />Nouveau devis</Link></Button>} />
      {totals ? (
        <Stats
          items={[
            { label: "Devis à signer", value: formatCents(totals.toSign.cents), note: totals.toSign.n ? `${plural(totals.toSign.n, "devis", "devis")} en attente` : "Aucun en attente", href: "/devis?etat=envoye" },
            { label: "À encaisser", value: formatCents(totals.toCollect.cents), note: totals.toCollect.n ? plural(totals.toCollect.n, "facture") : "Rien à recevoir", href: "/devis?vue=factures&etat=a_encaisser" },
            { label: "En retard", value: formatCents(totals.late.cents), note: totals.late.n ? plural(totals.late.n, "facture") : "Aucun retard", tone: totals.late.n ? "danger" : "default", href: "/devis?vue=factures&etat=retard" },
            ...(totals.collected ? [{ label: `Encaissé en ${totals.collected.year}`, value: formatCents(totals.collected.cents), tone: totals.collected.cents > 0 ? "success" as const : "default" as const, href: "/devis?vue=factures&etat=payee" }] : []),
          ]}
        />
      ) : <Section flush><Rows n={2} /></Section>}
      <Tabs value={view} onValueChange={(v) => at.set({ vue: v === "factures" ? v : null, etat: null, fiche: null }, "replace")} className="gap-5">
        <TabsList><TabsTrigger value="devis">Devis</TabsTrigger><TabsTrigger value="factures">Factures</TabsTrigger></TabsList>
        <TabsContent value="devis" className="flex flex-col gap-4"><Quotes /></TabsContent>
        <TabsContent value="factures" className="flex flex-col gap-4"><Invoices /></TabsContent>
      </Tabs>
      <QuotePanel id={quote} open={view === "devis" && !!fiche} onClose={close} onOpen={(id) => at.set({ fiche: id })} onInvoice={(id) => at.set({ vue: "factures", fiche: id, etat: null })} />
      <InvoicePanel id={invoice} open={view === "factures" && !!fiche} onClose={close} onOpen={(id) => at.set({ fiche: id })} />
    </Page>
  );
}

// ------------------------------------------------------------------------------------------------ outils communs

interface Filter<T> { value: string; label: string; test: (r: T) => boolean }
/** Filtre et recherche. Sur un petit écran, le filtre devient une liste. */
function Tools<T>({ rows, filters, value, term, onTerm, placeholder }: { rows: readonly T[]; filters: readonly Filter<T>[]; value: string; term: string; onTerm: (s: string) => void; placeholder: string }) {
  const at = useAddress();
  const set = (v: string) => at.set({ etat: v === "tous" ? null : v }, "replace");
  const options = filters.map((f) => ({ value: f.value, label: f.label, count: f.value === "tous" ? undefined : rows.filter(f.test).length }));
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choice label="Filtrer" value={value} onChange={set} options={options} className="hidden @3xl:flex" />
        <Pick label="Filtrer" value={value} onChange={set} options={options.map((o) => ({ value: o.value, label: o.count ? `${o.label} (${o.count})` : o.label }))} className="bg-card @md:w-56 @3xl:hidden" />
        <SearchField value={term} onChange={onTerm} placeholder={placeholder} className="@md:w-64" />
      </div>
    </div>
  );
}
function useList<T>(rows: readonly T[] | undefined, filters: readonly Filter<T>[], words: (r: T) => (string | undefined)[]) {
  const at = useAddress();
  const [term, setTerm] = useState("");
  const filter = filters.find((f) => f.value === at.get("etat")) ?? filters[0];
  const shown = (rows ?? []).filter((r) => filter.test(r) && matches(term, ...words(r)));
  return { term, setTerm, filter, shown, clear: () => { setTerm(""); at.set({ etat: null }, "replace"); } };
}
const Nothing = ({ onClear }: { onClear: () => void }) => <Section><EmptyState icon={SearchXIcon} title="Rien ne correspond" text="Essayez un autre mot ou un autre filtre." action={<Button variant="outline" onClick={onClear}>Tout afficher</Button>} /></Section>;
const open = (at: ReturnType<typeof useAddress>, id: string) => at.set({ fiche: id });

// ------------------------------------------------------------------------------------------------ devis

const is = (...s: QuoteState[]) => (r: QuoteRow) => s.includes(r.state);
const QUOTES: Filter<QuoteRow>[] = [
  { value: "tous", label: "Tous", test: () => true },
  { value: "brouillon", label: "Brouillons", test: is("brouillon") },
  { value: "envoye", label: "À signer", test: is("envoye") },
  { value: "expire", label: "Expirés", test: is("expire") },
  { value: "signe", label: "Signés", test: is("signe", "evenement_annule") },
  { value: "clos", label: "Sans suite", test: is("refuse", "annule", "remplace") },
];
const QCOLS = "@min-[54rem]:grid-cols-[minmax(0,1.6fr)_7rem_minmax(0,1.4fr)_8.5rem_7.5rem_8rem]";

/** Ce qu'il faut savoir d'un devis en une ligne. */
function follow(r: QuoteRow, today: string): string {
  const on = (at: number) => relativeDay(dayInParis(at), today);
  if (r.state === "brouillon") return `${r.version ? "Nouvelle version, commencée" : "Commencé"} ${on(r.createdAt)}`;
  if (r.state === "signe" || r.state === "evenement_annule") return r.signedAt ? `Signé ${on(r.signedAt)}` : "Signé";
  if (r.state === "envoye") return [r.views ? `Ouvert ${r.views} fois, ${on(r.seenAt!)}` : "Pas encore ouvert", r.remindedAt ? `relancé ${on(r.remindedAt)}` : isDay(r.validUntil) ? `valable jusqu'au ${shortDay(r.validUntil, today)}` : ""].filter(Boolean).join(", ");
  if (r.state === "expire") return `Expiré ${relativeDay(r.validUntil, today)}`;
  return r.sentAt ? `Envoyé ${on(r.sentAt)}` : "";
}

function Quotes() {
  const at = useAddress();
  const today = useToday();
  const rows = useQuery(api.quotes.list, {});
  const list = useList(rows, QUOTES, (r) => [r.number, r.client, r.eventName, r.eventType]);
  const remind = useSave(api.quotes.remind);
  if (!rows) return <Section flush><Rows n={7} /></Section>;
  if (!rows.length) return <Section><EmptyState icon={FileTextIcon} title="Aucun devis pour le moment" text="Le client le lit et le signe en ligne, avec le contrat." action={<Button asChild variant="outline"><Link href="/devis/nouveau">Préparer un devis</Link></Button>} /></Section>;
  return (
    <>
      <Tools rows={rows} filters={QUOTES} value={list.filter.value} term={list.term} onTerm={list.setTerm} placeholder="Chercher un devis" />
      {list.shown.length ? (
        <Section flush className="@container">
          <div aria-hidden className={cn("hidden gap-x-4 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground @min-[54rem]:grid", QCOLS)}><span>Événement</span><span>Date</span><span>Suivi</span><span>État</span><span className="text-right">Montant TTC</span><span /></div>
          <ul className="divide-y">
            {list.shown.map((r) => (
              <li key={r._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-muted/50", QCOLS)}>
                <div className="min-w-0"><button type="button" onClick={() => open(at, r._id)} className={cn(rowLink, "wrap-anywhere")}>{r.eventName || "Événement sans nom"}</button><p className="truncate text-muted-foreground">{r.number}, {r.client}</p></div>
                <span className="col-start-1 row-start-2 @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto">{isDay(r.eventDate) ? capital(shortDay(r.eventDate, today)) : <span className="text-muted-foreground">À préciser</span>}</span>
                <span className="col-span-2 row-start-3 flex items-center gap-1.5 text-muted-foreground @min-[54rem]:col-span-1 @min-[54rem]:row-start-auto">{r.state === "envoye" && r.views ? <EyeIcon aria-hidden className="size-4 shrink-0 text-tone-green" /> : null}<span className="min-w-0">{follow(r, today)}</span></span>
                <span className="col-start-2 row-start-2 justify-self-end @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto @min-[54rem]:justify-self-start"><StatusBadge {...STATE[r.state]} /></span>
                <Money cents={r.totalCents} className="col-start-2 row-start-1 self-start text-right font-medium @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto @min-[54rem]:self-center" />
                <span className={cn("relative z-1 justify-self-end", r.state === "envoye" && r.mail !== "sans_adresse" ? "col-span-2 @min-[54rem]:col-span-1" : "hidden @min-[54rem]:block")}>
                  {r.state === "envoye" && r.mail !== "sans_adresse" ? <ActionButton size="sm" variant="outline" icon={BellIcon} disabled={remind.pending} aria-label={`Relancer ${r.client}, ${r.number}`} onClick={() => void remind.run({ id: r._id }, r.mail === "email" ? `Relance envoyée à ${r.client}.` : "Relance prête à copier.").then((way) => way && way !== "email" && open(at, r._id))}>Relancer</ActionButton> : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : <Nothing onClear={list.clear} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ factures

const ICOLS = "@min-[54rem]:grid-cols-[minmax(0,1.6fr)_7rem_minmax(0,1.3fr)_7.5rem_8rem_8rem]";

function Invoices() {
  const at = useAddress();
  const today = useToday();
  const rows = useQuery(api.invoices.list, {});
  const late = (r: InvoiceRow) => r.status === "emise" && r.kind !== "avoir" && r.dueOn < today;
  const filters: Filter<InvoiceRow>[] = [
    { value: "tous", label: "Toutes", test: () => true },
    { value: "a_encaisser", label: "À encaisser", test: (r) => (r.status === "emise" && r.kind !== "avoir") || r.status === "prevue" },
    { value: "retard", label: "En retard", test: late },
    { value: "payee", label: "Payées", test: (r) => r.status === "payee" && r.kind !== "avoir" },
    { value: "avoir", label: "Avoirs", test: (r) => r.kind === "avoir" },
  ];
  // d'abord ce qui attend un geste : les retards, les émises, puis les prévues ; les réglées à la fin, la plus récente en premier
  const rank = (r: InvoiceRow) => (late(r) ? 0 : r.status === "emise" ? 1 : r.status === "prevue" ? 2 : 3);
  const sorted = rows ? [...rows].sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? (b.paidOn ?? b.issueOn).localeCompare(a.paidOn ?? a.issueOn) : a.dueOn.localeCompare(b.dueOn))) : undefined;
  const list = useList(sorted, filters, (r) => [r.number, r.client, r.eventName, INVOICE_KIND[r.kind]]);
  const remind = useSave(api.invoices.remind);
  if (!rows) return <Section flush><Rows n={7} /></Section>;
  if (!rows.length) return <Section><EmptyState icon={ReceiptTextIcon} title="Aucune facture pour le moment" text="L'acompte et le solde se préparent tout seuls à la signature d'un devis." action={<Button variant="outline" onClick={() => at.set({ vue: null }, "replace")}>Voir les devis</Button>} /></Section>;
  const info = (r: InvoiceRow): string =>
    r.status === "payee" ? `${r.kind === "avoir" ? "Remboursé" : "Payée"} ${r.paidOn ? relativeDay(r.paidOn, today) : ""}`
    : r.status === "annulee" ? ""
    : r.status === "prevue" ? `Part ${relativeDay(r.issueOn, today)}, à régler avant le ${shortDay(r.dueOn, today)}`
    : r.kind === "avoir" ? `Émis ${relativeDay(r.issueOn, today)}`
    : [`Échéance ${relativeDay(r.dueOn, today)}`, r.owedCents === r.amountCents ? "" : `reste ${formatCents(r.owedCents)}`, r.remindedAt ? `relancée ${relativeDay(dayInParis(r.remindedAt), today)}` : ""].filter(Boolean).join(", ");
  const canRemind = (r: InvoiceRow) => late(r) && r.mail !== "sans_adresse" && r.owedCents > 0;
  return (
    <>
      <Tools rows={rows} filters={filters} value={list.filter.value} term={list.term} onTerm={list.setTerm} placeholder="Chercher une facture" />
      {list.shown.length ? (
        <Section flush className="@container">
          <div aria-hidden className={cn("hidden gap-x-4 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground @min-[54rem]:grid", ICOLS)}><span>Événement</span><span>Facture</span><span>Suivi</span><span>État</span><span className="text-right">Montant TTC</span><span /></div>
          <ul className="divide-y">
            {list.shown.map((r) => (
              <li key={r._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-muted/50", ICOLS)}>
                <div className="min-w-0"><button type="button" onClick={() => open(at, r._id)} className={cn(rowLink, "wrap-anywhere")}><span className="sr-only">{INVOICE_KIND[r.kind]}, </span>{r.eventName || r.client}</button><p className="truncate text-muted-foreground">{r.client}</p></div>
                <span className="col-start-1 row-start-2 @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto"><span className="block">{INVOICE_KIND[r.kind]}</span>{r.number ? <span className="block text-xs text-muted-foreground">{r.number}</span> : null}</span>
                <span className="col-span-2 row-start-3 text-muted-foreground @min-[54rem]:col-span-1 @min-[54rem]:row-start-auto">{info(r)}</span>
                <span className="col-start-2 row-start-2 justify-self-end @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto @min-[54rem]:justify-self-start"><StatusBadge {...invoiceLabel(r, today)} /></span>
                <Money cents={r.amountCents} className="col-start-2 row-start-1 self-start text-right font-medium @min-[54rem]:col-start-auto @min-[54rem]:row-start-auto @min-[54rem]:self-center" />
                <span className={cn("relative z-1 justify-self-end", canRemind(r) ? "col-span-2 @min-[54rem]:col-span-1" : "hidden @min-[54rem]:block")}>
                  {canRemind(r) ? <ActionButton size="sm" variant="outline" icon={BellIcon} disabled={remind.pending} aria-label={`Relancer ${r.client}, ${r.number}`} onClick={() => void remind.run({ id: r._id }, r.mail === "email" ? `Relance envoyée à ${r.client}.` : "Relance prête à copier.").then((way) => way && way !== "email" && open(at, r._id))}>Relancer</ActionButton> : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : <Nothing onClear={list.clear} />}
    </>
  );
}
