"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { ContactIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { EmptyState, Initials, Money, Page, PageHeader, Pick, Rows, SearchField, Section, StatusBadge, matches } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { shortDay } from "@shared/dates";
import { TRADES } from "@shared/labels";
import { formatQty } from "@shared/money";
import { rowLink, useAddress, useOpenings } from "@/features/catalog/pieces";
import { VendorForm } from "./vendor-form";

const COLS = "@3xl:grid-cols-[minmax(0,1.6fr)_6.5rem_minmax(0,1.6fr)_7rem_3.5rem_11.5rem]";
const ALL = "Tous les métiers";

export function VendorsPage() {
  const all = useQuery(api.vendors.list, {});
  const router = useRouter();
  const at = useAddress();
  const [term, setTerm] = useState("");
  const [trade, setTrade] = useState<string>(ALL);
  const [showOld, setShowOld] = useState(false);
  const creating = at.get("nouveau") === "1";
  const openings = useOpenings(creating);
  const create = <Button onClick={() => at.set({ nouveau: "1" })}><PlusIcon data-icon="inline-start" />Nouveau prestataire</Button>;
  const hit = (x: NonNullable<typeof all>[number]) => (trade === ALL || x.trade === trade) && matches(term, x.name, x.trade, x.city, x.phone);
  const live = all?.filter((x) => !x.archived) ?? [];
  const old = all?.filter((x) => x.archived && hit(x)) ?? [];
  /** Rangés par métier, puis par nom. */
  const rows = TRADES.flatMap((t) => live.filter((x) => x.trade === t && hit(x)));
  const row = (x: (typeof live)[number]) => (
    <li key={x._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3 transition-colors hover:bg-muted/50", COLS)}>
      <span className="flex min-w-0 items-center gap-3"><Initials name={x.name} /><span className="flex min-w-0 flex-col"><Link href={`/prestataires/${x._id}`} className={rowLink}>{x.name}</Link><span className="text-xs text-muted-foreground"><span className="@3xl:hidden">{x.trade}{x.city ? ", " : ""}</span>{x.city}</span></span></span>
      <span className="hidden text-muted-foreground @3xl:block">{x.trade}</span>
      <span className={cn("text-muted-foreground @max-3xl:col-span-2 @max-3xl:row-start-2", !x.next && "@max-3xl:hidden")}>{x.next ? `${x.next.name}, ${shortDay(x.next.date)}` : "Aucune mission"}</span>
      <span className="hidden text-right @3xl:block"><Money cents={x.orderedCents} /></span>
      <span className="tnum hidden pl-3 @3xl:block">{x.rating === undefined ? null : <><span className="sr-only">Note : </span>{formatQty(x.rating)}</>}</span>
      <span className="@max-3xl:col-start-2 @max-3xl:row-start-1"><StatusBadge {...x.paperwork} /></span>
    </li>
  );
  return (
    <Page>
      <PageHeader title="Prestataires" description="Tarifs, missions, conditions et documents de chacun." actions={create} />
      {!all ? <Section flush><Rows n={8} /></Section> : all.length === 0 ? (
        <Section><EmptyState icon={ContactIcon} title="Votre carnet est vide" text="Ajoutez votre traiteur, votre DJ, votre fleuriste. Leurs commandes se prépareront à la signature des devis." /></Section>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Pick label="Métier" value={trade} onChange={setTrade} options={[ALL, ...TRADES.filter((t) => live.some((x) => x.trade === t))]} className="bg-card sm:w-56" />
            <SearchField value={term} onChange={setTerm} placeholder="Chercher un prestataire" />
          </div>
          {rows.length ? (
            <Section flush className="@container">
              <div aria-hidden className={cn("hidden gap-x-4 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground @3xl:grid", COLS)}><span>Prestataire</span><span>Métier</span><span>Prochaine mission</span><span className="text-right">Commandé HT</span><span className="pl-3">Note</span><span>Dossier</span></div>
              <ul className="divide-y">{rows.map(row)}</ul>
            </Section>
          ) : live.length || term ? <Section><EmptyState icon={SearchXIcon} title="Aucun prestataire ne correspond" action={<Button variant="outline" onClick={() => { setTerm(""); setTrade(ALL); }}>Tout afficher</Button>} /></Section> : null}
          {old.length ? (
            <div className="flex flex-col items-start gap-3">
              <Button variant="ghost" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>{showOld ? "Masquer les archives" : `Voir ${old.length > 1 ? `les ${old.length} prestataires archivés` : "le prestataire archivé"}`}</Button>
              {showOld ? <Section flush title="Archivés" className="@container w-full"><ul className="divide-y">{old.map(row)}</ul></Section> : null}
            </div>
          ) : null}
        </>
      )}
      <VendorForm key={openings} open={creating} onClose={() => at.set({ nouveau: null }, "replace")} onSaved={(id) => router.replace(`/prestataires/${id}`)} />
    </Page>
  );
}
