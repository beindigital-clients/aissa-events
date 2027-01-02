"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon, PlusIcon, SearchXIcon, UsersIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { ClientRow } from "@convex/clients";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Choice, EmptyState, Initials, Money, Page, PageHeader, Rows, SearchField, Section, StatusBadge, matches } from "@/components/kit";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { shortDay } from "@shared/dates";
import type { Label } from "@shared/labels";
import { ClientEditor, ClientPanel } from "./client-panel";

const STATE: Record<ClientRow["state"], Label> = { client: { label: "Client", tone: "success" }, option: { label: "En option", tone: "warning" }, prospect: { label: "Prospect", tone: "info" } };
type Filter = "tous" | "client" | "prospect" | "archives";
type Sort = "recent" | "nom" | "date" | "total" | "due";
/** Le premier clic donne l'ordre le plus utile : les noms de A à Z, les montants du plus grand au plus petit. */
const ORDER: Record<Sort, { compare: (a: ClientRow, b: ClientRow) => number }> = {
  recent: { compare: (a, b) => b.lastAt - a.lastAt },
  nom: { compare: (a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) },
  date: { compare: (a, b) => (a.event?.date ?? "9999").localeCompare(b.event?.date ?? "9999") },
  total: { compare: (a, b) => b.totalCents - a.totalCents },
  due: { compare: (a, b) => b.dueCents - a.dueCents },
};
const inFilter = (r: ClientRow, f: Filter): boolean => (f === "archives" ? r.archived : !r.archived && (f === "tous" || (f === "prospect") === (r.state === "prospect")));
const hrefOf = (r: ClientRow): string => (r.clientId ? `/clients?fiche=${r.clientId}` : `/demandes?fiche=${r.requestId}`);

export function ClientsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const rows = useQuery(api.clients.list, {});
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("tous");
  const [sort, setSort] = useState<{ by: Sort; flip: boolean }>({ by: "nom", flip: false });
  const fiche = params.get("fiche");
  const creating = params.get("nouveau") === "1";
  const close = () => router.replace("/clients", { scroll: false });
  const searching = term.trim() !== "";
  const shown = (rows ?? [])
    .filter((r) => (searching ? matches(term, r.name, r.contactName, r.email, r.phone, r.phone?.replace(/\s/g, ""), r.event?.name, r.requestType) : inFilter(r, filter)))
    .sort((a, b) => (sort.flip ? -1 : 1) * ORDER[sort.by].compare(a, b) || ORDER.nom.compare(a, b));
  const archives = (rows ?? []).some((r) => r.archived);
  const head = (by: Sort, label: string, right?: boolean) => {
    const on = sort.by === by;
    const Icon = !on ? ChevronsUpDownIcon : sort.flip ? ArrowUpIcon : ArrowDownIcon;
    return (
      <TableHead aria-sort={on ? (sort.flip ? "descending" : "ascending") : undefined} className={cn(right && "text-right")}>
        <button type="button" onClick={() => setSort({ by, flip: on && !sort.flip })} className={cn("-mx-2 inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50", on && "text-foreground")}>{label}<Icon className="size-3.5" aria-hidden /></button>
      </TableHead>
    );
  };
  const what = (r: ClientRow) => (r.event ? `${r.event.name}, ${shortDay(r.event.date, today)}` : r.requestType ? `Demande, ${r.requestType.toLowerCase()}` : "");
  return (
    <Page>
      <PageHeader title="Clients" description="Vos clients, et les personnes qui vous ont écrit." actions={<Button onClick={() => router.push("/clients?nouveau=1", { scroll: false })}><PlusIcon data-icon="inline-start" />Nouveau client</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choice label="Afficher" value={filter} onChange={(f) => { setFilter(f); setTerm(""); }} options={[{ value: "tous", label: "Tous" }, { value: "client", label: "Clients" }, { value: "prospect", label: "Prospects" }, ...(archives ? [{ value: "archives" as const, label: "Archivés" }] : [])]} />
        <SearchField value={term} onChange={setTerm} placeholder="Nom, téléphone ou e-mail" />
      </div>
      <Section flush>
        {rows === undefined ? (
          <Rows />
        ) : shown.length === 0 ? (
          searching ? (
            <EmptyState icon={SearchXIcon} title="Aucun résultat" text={`Personne ne correspond à « ${term.trim()} ».`} action={<Button variant="outline" onClick={() => setTerm("")}>Effacer la recherche</Button>} />
          ) : rows.length === 0 ? (
            <EmptyState icon={UsersIcon} title="Aucun client pour le moment" text="Une demande devient un client dès que vous préparez son devis." action={<Button variant="outline" onClick={() => router.push("/clients?nouveau=1")}>Ajouter un client</Button>} />
          ) : (
            <EmptyState icon={UsersIcon} title="Personne dans cette liste" action={<Button variant="outline" onClick={() => setFilter("tous")}>Voir tout le monde</Button>} />
          )
        ) : (
          <div className="@container">
            <ul className="divide-y @min-[52.25rem]:hidden">
              {shown.map((r) => (
                <li key={r.key}>
                  <Link href={hrefOf(r)} scroll={false} className="flex items-start gap-3 px-5 py-4 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                    <Initials name={r.name} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold wrap-anywhere">{r.name}</span><StatusBadge {...STATE[r.state]} /></span>
                      <span className="text-muted-foreground wrap-anywhere">{what(r)}</span>
                      <span className="tnum text-muted-foreground">{r.phone ?? r.email}</span>
                      {r.totalCents ? <span><Money cents={r.totalCents} className="font-medium" />{r.dueCents > 0 ? <span className="text-muted-foreground">, reste <Money cents={r.dueCents} /></span> : null}</span> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="hidden @min-[52.25rem]:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    {head("nom", "Nom")}
                    <TableHead className="hidden @5xl:table-cell">Type</TableHead>
                    {head("date", "Événement")}
                    <TableHead className="in-data-large-text:@max-6xl:hidden">Téléphone</TableHead>
                    {head("total", "Montant TTC", true)}
                    {head("due", "Reste à payer", true)}
                    <TableHead>Statut</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => (
                    <TableRow key={r.key} className="relative">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Initials name={r.name} />
                          <Link href={hrefOf(r)} scroll={false} className="max-w-64 truncate font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">{r.name}</Link>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground @5xl:table-cell">{r.kind === "entreprise" ? "Entreprise" : "Particulier"}</TableCell>
                      <TableCell className="text-muted-foreground"><span className="line-clamp-2 w-44 whitespace-normal wrap-anywhere @5xl:w-auto @5xl:max-w-72">{what(r)}</span></TableCell>
                      <TableCell className="tnum whitespace-nowrap in-data-large-text:@max-6xl:hidden">{r.phone}</TableCell>
                      <TableCell className="text-right">{r.totalCents ? <Money cents={r.totalCents} /> : null}</TableCell>
                      <TableCell className="text-right">{r.dueCents ? <Money cents={r.dueCents} className={r.dueCents < 0 ? "text-tone-copper" : undefined} /> : null}</TableCell>
                      <TableCell><StatusBadge {...STATE[r.state]} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </Section>
      {fiche ? <ClientPanel key={fiche} id={fiche} onClose={close} /> : null}
      {creating ? <ClientEditor onClose={close} onDone={(id) => router.replace(`/clients?fiche=${id}`, { scroll: false })} /> : null}
    </Page>
  );
}
