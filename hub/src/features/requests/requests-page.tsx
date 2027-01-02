"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { InboxIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Choice, EmptyState, Initials, Rows, SearchField, StatusBadge, matches } from "@/components/kit";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { dayInParis, daysBetween, shortDay, timeInParis } from "@shared/dates";
import { REQUEST_SOURCE, REQUEST_STATUS } from "@shared/labels";
import { RequestForm } from "./request-form";
import { RequestView } from "./request-view";

type Row = FunctionReturnType<typeof api.requests.list>[number];
type Filter = "traiter" | "cours" | "classees" | "toutes";
const isClosed = (r: Row): boolean => r.archived || r.status === "gagne" || r.status === "perdu";
const inFilter = (r: Row, f: Filter): boolean => f === "toutes" || (f === "classees" ? isClosed(r) : !isClosed(r) && (r.status === "nouveau") === (f === "traiter"));

/** À droite de la liste sur un grand écran, à sa place sur un petit. */
const isWide = (): boolean => window.matchMedia("(min-width: 64rem)").matches;

export function RequestsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const selected = params.get("fiche");
  const creating = params.get("nouveau") === "1";
  const rows = useQuery(api.requests.list, {});
  const [filter, setFilter] = useState<Filter>("traiter");
  const [term, setTerm] = useState("");
  const searching = term.trim() !== "";
  const name = (r: Row) => r.company ?? r.name;
  const found = (rows ?? []).filter((r) => (searching ? matches(term, r.name, r.company, r.email, r.phone, r.phone?.replace(/\s/g, ""), r.eventType, r.preview, r.eventDate ? shortDay(r.eventDate, today) : "") : inFilter(r, filter)));
  // la demande ouverte reste dans la liste même si elle vient de changer d'état : elle ne disparaît pas sous les yeux
  const shown = (rows ?? []).filter((r) => found.includes(r) || (!searching && r._id === selected));
  const count = (f: Filter) => (rows ?? []).filter((r) => inFilter(r, f)).length;
  const first = found[0]?._id;
  const open = (id: string | null, replace = false) => router[replace ? "replace" : "push"](id ? `/demandes?fiche=${id}` : "/demandes", { scroll: !replace });

  useEffect(() => {
    if (!selected && !creating && !searching && first && isWide()) router.replace(`/demandes?fiche=${first}`, { scroll: false });
  }, [selected, creating, searching, first, router]);

  const change = (f: Filter) => {
    setFilter(f);
    setTerm("");
    const current = rows?.find((r) => r._id === selected);
    if (selected && !(current && inFilter(current, f))) open(null, true);
  };
  return (
    <div className="relative grid flex-1 grid-cols-[minmax(0,1fr)] bg-card lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      {selected ? <h1 className="sr-only lg:hidden">Demandes</h1> : null}
      <section aria-label="Liste des demandes" className={cn("flex flex-col border-r lg:sticky lg:top-16 lg:h-[calc(100svh-4rem)] lg:overflow-y-auto", selected && "max-lg:hidden")}>
        <div className="flex flex-col gap-4 px-5 pt-6 pb-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-serif text-3xl leading-tight font-normal tracking-tight">Demandes</h1>
            <Button variant="outline" size="icon" aria-label="Nouvelle demande" onClick={() => router.push("/demandes?nouveau=1")}><PlusIcon /></Button>
          </div>
          <SearchField value={term} onChange={setTerm} placeholder="Nom, téléphone, type" className="sm:w-full" />
          <Choice label="Afficher" value={filter} onChange={change} options={[{ value: "traiter", label: "À traiter", count: count("traiter") }, { value: "cours", label: "En cours" }, { value: "classees", label: "Classées" }, { value: "toutes", label: "Toutes" }]} className="w-full [&>button]:flex-auto [&>button]:px-2!" />
        </div>
        {rows === undefined ? (
          <Rows n={4} />
        ) : shown.length ? (
          <ul className="flex flex-col divide-y border-y">
            {shown.map((r) => (
              <li key={r._id}>
                <button type="button" onClick={() => open(r._id, !!selected && isWide())} aria-current={r._id === selected ? "true" : undefined} className={cn("flex w-full items-start gap-3 px-5 py-4 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset", r._id === selected && "bg-accent hover:bg-accent")}>
                  <Initials name={name(r)} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold">{name(r)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{when(r.lastMessageAt, today)}</span>
                    </span>
                    <span className="truncate">{r.eventType}{r.eventDate ? `, ${shortDay(r.eventDate, today)}` : ""}</span>
                    <span className="truncate text-muted-foreground">{r.mine ? "Vous : " : ""}{r.preview || REQUEST_SOURCE[r.source]}</span>
                    <StatusBadge {...(r.archived ? { label: "Archivée", tone: "neutral" as const } : REQUEST_STATUS[r.status])} className="mt-2" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : searching ? (
          <EmptyState icon={SearchXIcon} title="Aucun résultat" text={`Rien ne correspond à « ${term.trim()} ».`} action={<Button variant="outline" onClick={() => setTerm("")}>Effacer la recherche</Button>} />
        ) : rows.length === 0 ? (
          <EmptyState icon={InboxIcon} title="Aucune demande" text="Les messages envoyés depuis votre site arriveront ici." action={<Button onClick={() => router.push("/demandes?nouveau=1")}>Noter une demande</Button>} />
        ) : (
          <EmptyState icon={InboxIcon} title={filter === "traiter" ? "Tout est répondu" : "Aucune demande ici"} action={<Button variant="outline" onClick={() => change("toutes")}>Voir toutes les demandes</Button>} />
        )}
      </section>
      <section aria-label="Demande ouverte" className={cn("flex min-w-0 flex-col bg-background", !selected && "max-lg:hidden")}>
        {selected ? <RequestView key={selected} id={selected} onBack={() => open(null)} /> : rows && !first ? <EmptyState icon={InboxIcon} title="Aucune demande ouverte" text={rows.length ? "Choisissez une demande dans la liste." : "Une demande s'affiche ici en entier, avec la date, vos réponses prêtes et le bouton pour préparer le devis."} /> : null}
      </section>
      {creating ? <RequestForm onClose={() => router.replace("/demandes")} onCreated={(id) => open(id, true)} /> : null}
    </div>
  );
}

const when = (at: number, today: string): string => {
  const day = dayInParis(at);
  const n = daysBetween(day, today);
  return n === 0 ? timeInParis(at) : n === 1 ? "Hier" : shortDay(day, today);
};
