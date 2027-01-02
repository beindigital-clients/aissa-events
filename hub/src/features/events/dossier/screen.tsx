"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Crumb } from "@/components/shell/crumb";
import { EmptyState, Page, Pick, Rows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAddress } from "../address";
import { ContractTab } from "./contract";
import { Dialogs } from "./dialogs";
import { FollowUp } from "./follow-up";
import { Header, Steps } from "./header";
import { FinancesTab } from "./finances";
import { RunTab } from "./run";
import { Services } from "./services";
import { DossierProvider, type Tab, type Window } from "./shared";
import { Supply } from "./supply";
import { Venue } from "./venue";

const TABS: { value: Tab; label: string }[] = [
  { value: "suivi", label: "Suivi" },
  { value: "contrat", label: "Contrat" },
  { value: "prestations", label: "Prestations" },
  { value: "prestataires", label: "Prestataires et matériel" },
  { value: "lieu", label: "Espace Events" },
  { value: "jour", label: "Jour J" },
  { value: "finances", label: "Finances" },
];

export function DossierScreen({ id }: { id: string }) {
  const router = useRouter();
  const { get, push } = useAddress();
  const d = useQuery(api.dossier.get, { id });
  const me = useQuery(api.auth.me, {});
  const [open, setOpen] = useState<Window>(null);
  const other = d && d.event.kind !== "evenement" ? d.event : null;
  useEffect(() => {
    if (other) router.replace(`/evenements?mois=${other.date.slice(0, 7)}&fiche=${other._id}`);
  }, [other, router]);

  const atHome = d?.event.venue === "espace";
  const admin = me?.role === "admin";
  const tabs = TABS.filter((t) => t.value !== "lieu" || atHome).map((t) => (t.value === "finances" && !admin ? { ...t, label: "Factures" } : t));
  const tab = tabs.find((t) => t.value === get("onglet"))?.value ?? "suivi";
  const goTab = useCallback((t: Tab, more: Record<string, string | null> = {}) => push({ onglet: t === "suivi" ? null : t, etat: null, ...more }), [push]);
  const closed = d?.event.status === "annule";
  const tools = useMemo(() => (d && me ? { d, closed, admin, open: setOpen, goTab } : null), [d, me, closed, admin, goTab]);

  const strip = useRef<HTMLDivElement>(null);
  const ready = !!tools && !other;
  useEffect(() => {
    strip.current?.querySelector("[data-state=active]")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [tab, ready]);

  if (d === null)
    return (
      <Page>
        <EmptyState icon={SearchXIcon} title="Ce dossier n'existe plus" text="Le lien est ancien, ou l'événement a été supprimé." action={<Button asChild><Link href="/evenements">Voir le calendrier</Link></Button>} />
      </Page>
    );
  if (!tools || other) return <Page><Skeleton className="h-20 w-full max-w-xl" /><Skeleton className="h-20 w-full" /><div className="rounded-xl bg-card ring-1 ring-border"><Rows /></div></Page>;
  return (
    <DossierProvider value={tools}>
      <Crumb label={tools.d.event.name} />
      <Page>
        <Header brief={tab !== "suivi"} />
        <Steps brief={tab !== "suivi"} />
        <Tabs value={tab} onValueChange={(v) => goTab(v as Tab)} className="gap-5">
          <div className="lg:hidden"><Pick label="Partie du dossier" value={tab} onChange={goTab} options={tabs} className="h-11! bg-card font-medium" /></div>
          <div ref={strip} className="no-scrollbar overflow-x-auto border-b max-lg:hidden">
            <TabsList variant="line" aria-label="Parties du dossier" className="h-11!">
              {tabs.map((t) => <TabsTrigger key={t.value} value={t.value} className="group-data-horizontal/tabs:after:bottom-0">{t.label}</TabsTrigger>)}
            </TabsList>
          </div>
          <TabsContent value="suivi"><FollowUp /></TabsContent>
          <TabsContent value="contrat"><ContractTab /></TabsContent>
          <TabsContent value="prestations"><Services /></TabsContent>
          <TabsContent value="prestataires"><Supply /></TabsContent>
          {atHome ? <TabsContent value="lieu"><Venue /></TabsContent> : null}
          <TabsContent value="jour"><RunTab /></TabsContent>
          <TabsContent value="finances"><FinancesTab /></TabsContent>
        </Tabs>
      </Page>
      <Dialogs window={open} onClose={() => setOpen(null)} />
    </DossierProvider>
  );
}
