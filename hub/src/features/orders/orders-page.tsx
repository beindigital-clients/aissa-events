"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { PlusIcon, SearchXIcon, ShoppingCartIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ActionButton, Choice, EmptyState, Money, Page, PageHeader, Pick, Rows, SearchField, Section, Stats, StatusBadge, matches } from "@/components/kit";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { shortDay } from "@shared/dates";
import { formatCents } from "@shared/money";
import { plural, rowLink, useAddress, useOpenings } from "@/features/catalog/pieces";
import { OrderForm } from "./order-form";
import { OrderPanel, orderLabel, stepLabel, stepOf, type OrderStep } from "./order-panel";

const COLS = "@min-[54rem]:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_6.5rem_11rem_9.5rem] @min-[54rem]:gap-x-5";
const STEPS = [
  { value: "en-cours", label: "En cours" },
  { value: "a-envoyer", label: "À envoyer" },
  { value: "envoyees", label: "Envoyées" },
  { value: "confirmees", label: "Confirmées" },
  { value: "a-payer", label: "À payer" },
  { value: "terminees", label: "Terminées" },
] as const;
type Step = (typeof STEPS)[number]["value"];
const ALL = "tous";

export function OrdersPage() {
  const all = useQuery(api.orders.list, {});
  const today = useToday();
  const at = useAddress();
  const [term, setTerm] = useState("");
  const confirm = useSave(api.orders.confirm);
  const [confirming, setConfirming] = useState<string | null>(null);
  const fiche = at.get("fiche");
  const creating = at.get("nouveau") === "1";
  const openings = useOpenings(creating);
  const start = at.get("geste") as OrderStep | null;
  const close = () => at.set({ fiche: null, geste: null, nouveau: null }, "replace");
  const header = <PageHeader title="Achats" description="Les commandes passées aux prestataires et leurs factures." actions={<Button onClick={() => at.set({ nouveau: "1", fiche: null })}><PlusIcon data-icon="inline-start" />Nouvelle commande</Button>} />;
  if (!all) return <Page>{header}<Section flush><Rows n={8} /></Section></Page>;

  type Row = (typeof all)[number];
  const step = STEPS.find((s) => s.value === at.get("etape"))?.value ?? "en-cours";
  const vendor = at.get("prestataire") ?? ALL;
  const event = at.get("evenement") ?? ALL;
  const tell = (o: Row) => o.status === "annulee" && !!o.changed;
  const IN: Record<Step, (o: Row) => boolean> = {
    "en-cours": (o) => tell(o) || (o.status !== "payee" && o.status !== "annulee"), "a-envoyer": (o) => o.status === "a_envoyer" || tell(o), envoyees: (o) => o.status === "envoyee", confirmees: (o) => o.status === "confirmee", "a-payer": (o) => o.status === "facture",
    terminees: (o) => o.status === "payee" || (o.status === "annulee" && !o.changed),
  };
  const late = (o: Row) => o.status === "facture" && !!o.invoice?.dueOn && o.invoice.dueOn < today;
  const scoped = all.filter((o) => (vendor === ALL || o.vendorId === vendor) && (event === ALL || (o.eventId ?? "aucun") === event) && matches(term, o.number, o.title, o.vendorName, o.event?.name, o.invoice?.ref));
  const rows = scoped.filter(IN[step]);
  // ce qu'un prestataire doit apprendre passe en premier ; les factures à payer se rangent par échéance, le passé du plus récent au plus ancien
  if (step === "a-payer") rows.sort((a, b) => (a.invoice?.dueOn ?? "9999").localeCompare(b.invoice?.dueOn ?? "9999"));
  else if (step === "terminees") rows.reverse();
  else rows.sort((a, b) => Number(!!b.changed) - Number(!!a.changed));
  const stat = (f: (o: Row) => boolean) => {
    const xs = all.filter(f);
    return { n: xs.length, cents: xs.reduce((a, o) => a + o.dueCents, 0) };
  };
  const [toSend, waiting, firm, toPay] = [stat((o) => o.status === "a_envoyer"), stat(IN.envoyees), stat(IN.confirmees), stat(IN["a-payer"])];
  const lateN = all.filter(late).length;
  const count = (n: number) => (n ? plural(n, "commande") : "Aucune commande");
  const vendors = [...new Map(all.map((o) => [o.vendorId as string, o.vendorName]))].sort((a, b) => a[1].localeCompare(b[1], "fr"));
  const events = [...new Map(all.flatMap((o) => (o.event ? [[o.event._id as string, o.event] as const] : []))).values()].sort((a, b) => b.date.localeCompare(a.date));
  const filtered = vendor !== ALL || event !== ALL || !!term.trim();
  const go = async (o: Row) => {
    const next = stepOf(o);
    if (next === "confirmer") {
      setConfirming(o._id);
      await confirm.run({ id: o._id }, `Commande ${o.number} confirmée.`);
      setConfirming(null);
    } else if (next) at.set({ fiche: o._id, geste: next });
  };
  return (
    <Page>
      {header}
      {all.length === 0 ? (
        <Section><EmptyState icon={ShoppingCartIcon} title="Aucune commande pour le moment" text="À la signature d'un devis, les commandes aux prestataires se préparent toutes seules. Vous pouvez aussi en créer une." /></Section>
      ) : (
        <>
          <Stats
            items={[
              { label: "À envoyer", value: formatCents(toSend.cents), note: count(toSend.n), href: "/achats?etape=a-envoyer" },
              { label: "En attente de réponse", value: formatCents(waiting.cents), note: count(waiting.n), href: "/achats?etape=envoyees" },
              { label: "Confirmé", value: formatCents(firm.cents), note: count(firm.n), href: "/achats?etape=confirmees" },
              { label: "À payer, HT", value: formatCents(toPay.cents), note: lateN ? `${lateN} en retard` : toPay.n ? plural(toPay.n, "facture") : "Rien à payer", tone: lateN ? "danger" : "default", href: "/achats?etape=a-payer" },
            ]}
          />
          <div className="@container flex flex-col gap-3">
            <Choice label="Étape" value={step} onChange={(v) => at.set({ etape: v === "en-cours" ? null : v }, "replace")} options={STEPS.map((s) => ({ ...s, count: s.value === "terminees" ? undefined : scoped.filter(IN[s.value]).length }))} className="hidden self-start @3xl:flex" />
            <div className="flex flex-wrap gap-3">
              <Pick label="Étape" value={step} onChange={(v) => at.set({ etape: v === "en-cours" ? null : v }, "replace")} options={STEPS.map((s) => ({ value: s.value, label: `${s.label} (${scoped.filter(IN[s.value]).length})` }))} className="bg-card @3xl:hidden" />
              <Pick label="Prestataire" value={vendor} onChange={(v) => at.set({ prestataire: v === ALL ? null : v }, "replace")} options={[{ value: ALL, label: "Tous les prestataires" }, ...vendors.map(([value, label]) => ({ value, label }))]} className="bg-card @md:w-56" />
              <Pick label="Événement" value={event} onChange={(v) => at.set({ evenement: v === ALL ? null : v }, "replace")} options={[{ value: ALL, label: "Tous les événements" }, { value: "aucun", label: "Sans événement" }, ...events.map((e) => ({ value: e._id as string, label: `${e.name}, ${shortDay(e.date)}` }))]} className="bg-card @md:w-64" />
              <SearchField value={term} onChange={setTerm} placeholder="Numéro, prestation, facture" className="@md:ml-auto sm:w-64" />
            </div>
          </div>
          {rows.length ? (
            <Section flush className="@container">
              <div aria-hidden className={cn("hidden gap-x-4 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground @min-[54rem]:grid", COLS)}><span>Commande</span><span>Événement</span><span>Prestation</span><span className="text-right">Montant HT</span><span>Étape</span><span /></div>
              <ul className="divide-y">
                {rows.map((o) => {
                  const gap = o.invoice ? o.invoice.cents - o.totalCents : 0;
                  return (
                    <li key={o._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-muted/50", COLS)}>
                      <span className="flex min-w-0 flex-col items-start"><button type="button" onClick={() => at.set({ fiche: o._id, geste: null })} className={rowLink}>{o.vendorName}</button><span className="text-xs text-muted-foreground">{o.number}</span></span>
                      <span className="flex min-w-0 flex-col @max-[54rem]:col-span-2">{o.event ? <><span>{o.event.name}</span><span className="text-xs text-muted-foreground">{shortDay(o.event.date)}</span></> : <><span className="text-muted-foreground">Sans événement</span>{o.neededOn ? <span className="text-xs text-muted-foreground">{shortDay(o.neededOn)}</span> : null}</>}</span>
                      <span className="line-clamp-2 min-w-0 text-muted-foreground @max-[54rem]:col-span-2">{o.title}</span>
                      <span className="flex flex-col items-end text-right @max-[54rem]:col-start-2 @max-[54rem]:row-start-1"><Money cents={o.dueCents} className="font-medium" />{gap ? <span className={cn("text-xs", gap > 0 ? "text-tone-copper" : "text-tone-green")}><Money cents={gap} sign /><span className="sr-only"> par rapport à la commande</span></span> : null}</span>
                      <span className="flex flex-col items-start gap-1"><StatusBadge {...orderLabel(o)} />{o.status === "facture" && o.invoice?.dueOn ? <span className={cn("text-xs", late(o) ? "font-medium text-tone-copper" : "text-muted-foreground")}>{late(o) ? "En retard, prévu le " : "Avant le "}{shortDay(o.invoice.dueOn)}</span> : null}</span>
                      <span className="flex justify-end">{stepOf(o) ? <ActionButton variant="outline" pending={confirming === o._id} onClick={() => void go(o)} className="relative z-10" aria-label={`${stepLabel(o)}, ${o.vendorName}, ${o.number}`}>{stepLabel(o)}</ActionButton> : null}</span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : (
            <Section><EmptyState icon={filtered ? SearchXIcon : ShoppingCartIcon} title={filtered ? "Aucune commande ne correspond" : "Rien à traiter ici"} action={filtered ? <Button variant="outline" onClick={() => { setTerm(""); at.set({ prestataire: null, evenement: null }, "replace"); }}>Effacer les filtres</Button> : undefined} /></Section>
          )}
        </>
      )}
      <OrderPanel id={fiche} open={!!fiche} onClose={close} start={start ?? undefined} />
      <OrderForm key={openings} open={creating} onClose={close} start={{ vendorId: vendor === ALL ? undefined : vendor, eventId: event === ALL || event === "aucun" ? undefined : event }} onSaved={(id) => at.set({ nouveau: null, fiche: id, geste: null }, "replace")} />
    </Page>
  );
}
