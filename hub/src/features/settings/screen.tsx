"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { LockIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Badge } from "@/components/ui/badge";
import { Confirm, EmptyState, Page, PageHeader, Pick, Rows, Section } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { cn } from "@/lib/utils";
import { Account } from "./account";
import { Company } from "./company";
import { Connections } from "./connections";
import { Contract } from "./contract";
import { DirtyContext } from "./draft";
import { FixedCosts } from "./fixed-costs";
import { Messages } from "./messages";
import { Preparation } from "./preparation";
import { Team } from "./team";
import { Terms } from "./terms";

const SECTIONS = [
  { id: "entreprise", label: "Entreprise", admin: true },
  { id: "devis", label: "Devis et TVA", admin: true },
  { id: "contrat", label: "Contrat type", admin: true },
  { id: "preparation", label: "Étapes et jour J", admin: true },
  { id: "charges", label: "Charges fixes", admin: true },
  { id: "compte", label: "Mon compte", admin: false },
  { id: "acces", label: "Accès de l'équipe", admin: true },
  { id: "messages", label: "Messages envoyés", admin: false },
  { id: "connexions", label: "Connexions", admin: true },
] as const;
type Id = (typeof SECTIONS)[number]["id"];

export function SettingsScreen() {
  const me = useQuery(api.auth.me, {});
  const at = useAddress();
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const waiting = useQuery(api.outboxView.list, { only: "attente" })?.pending ?? 0;
  const admin = me?.role === "admin";
  const sections = SECTIONS.filter((s) => admin || !s.admin);
  const asked = SECTIONS.find((s) => s.id === at.get("section"));
  const current = asked ?? (admin ? SECTIONS[0] : SECTIONS[5]);
  const href = (id: string) => `/reglages?section=${id}`;

  // une saisie non enregistrée ne se perd pas par un simple clic, ici ou dans le menu
  const open = useCallback((to: string) => (dirty ? setLeaving(to) : router.push(to)), [dirty, router]);
  useEffect(() => {
    if (!dirty) return;
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey || a.origin !== window.location.origin || a.getAttribute("href")?.startsWith("#")) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(a.pathname + a.search);
    };
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener("click", click, true);
    window.addEventListener("beforeunload", unload);
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty]);

  if (!me) return <Page><Rows /></Page>;
  return (
    <Page>
      <PageHeader title="Réglages" />
      <div className="@container">
        <div className="grid items-start gap-6 @3xl:grid-cols-[14rem_minmax(0,1fr)] @3xl:gap-10">
          <Pick label="Section des réglages" className="@3xl:hidden" value={current.id} onChange={(v: Id) => open(href(v))} options={sections.map((s) => ({ value: s.id, label: s.id === "messages" && waiting ? `${s.label} (${waiting} en attente)` : s.label }))} />
          <nav aria-label="Sections des réglages" className="sticky top-22 @max-3xl:hidden">
            <ul className="flex flex-col gap-0.5">
              {sections.map((s) => (
                <li key={s.id}>
                  <Link href={href(s.id)} aria-current={s.id === current.id ? "page" : undefined} className={cn("flex min-h-10 items-center justify-between gap-2 rounded-md px-3 py-2 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50", s.id === current.id && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground")}>
                    {s.label}
                    {s.id === "messages" && waiting ? <Badge variant="warning" aria-label={`${waiting} en attente`}>{waiting}</Badge> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex max-w-3xl min-w-0 flex-col gap-6">
            <h2 className="sr-only">{current.label}</h2>
            <DirtyContext.Provider value={setDirty}>
              {current.admin && !admin ? (
                <Section><EmptyState icon={LockIcon} title="Réservé à l'administration" text="Votre accès ne permet pas de modifier ces réglages. Demandez à la personne qui administre le hub." /></Section>
              ) : <Content key={current.id} id={current.id} />}
            </DirtyContext.Provider>
          </div>
      </div>
      </div>
      <Confirm open={leaving !== null} onOpenChange={(o) => !o && setLeaving(null)} title="Quitter sans enregistrer ?" text="Ce que vous venez de modifier sera perdu." confirm="Quitter" danger onConfirm={() => { const to = leaving!; setDirty(false); setLeaving(null); router.push(to); }} />
    </Page>
  );
}

function Content({ id }: { id: Id }) {
  switch (id) {
    case "compte": return <Account />;
    case "acces": return <Team />;
    case "messages": return <Messages />;
    case "connexions": return <Connections />;
    default: return <WithSettings id={id} />;
  }
}
function WithSettings({ id }: { id: "entreprise" | "devis" | "contrat" | "preparation" | "charges" }) {
  const s: SettingsDoc | undefined = useQuery(api.settings.get, {});
  if (!s) return <Section flush><Rows /></Section>;
  switch (id) {
    case "entreprise": return <Company s={s} />;
    case "devis": return <Terms s={s} />;
    case "contrat": return <Contract s={s} />;
    case "preparation": return <Preparation s={s} />;
    case "charges": return <FixedCosts s={s} />;
  }
}
