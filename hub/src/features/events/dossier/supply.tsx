"use client";

import { useState } from "react";
import Link from "next/link";
import { PlusIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ActionButton, Money, QtyInput, Section, StatusBadge } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { OrderForm } from "@/features/orders/order-form";
import { OrderPanel, orderLabel, stepLabel, stepOf } from "@/features/orders/order-panel";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { telHref } from "@shared/contact";
import { formatQty } from "@shared/money";
import { useAddress } from "../address";
import { Nothing, useDossier, type Dossier } from "./shared";

export function Supply() {
  return <div className="flex flex-col gap-5"><Orders /><Material /></div>;
}

function Orders() {
  const { d, closed } = useDossier();
  const address = useAddress();
  const [fresh, setFresh] = useState(false);
  const shown = address.get("commande");
  return (
    <Section title="Commandes de l'événement" action={closed ? undefined : <Button variant="outline" onClick={() => setFresh(true)}><PlusIcon data-icon="inline-start" />Nouvelle commande</Button>} flush>
      {d.orders.length ? (
        <ul className="divide-y border-t">
          {d.orders.map((o) => {
            const next = stepOf(o);
            return (
              <li key={o._id} className={cn("grid gap-x-5 gap-y-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center", o.status === "annulee" && !o.changed && "text-muted-foreground")}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><Link href={`/prestataires/${o.vendorId}`} className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{o.vendor}</Link><StatusBadge {...orderLabel(o)} /></p>
                  <p className="break-words text-muted-foreground">{o.title}</p>
                  {o.phone ? <a href={telHref(o.phone)} className="tnum inline-flex min-h-8 items-center rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{o.phone}</a> : null}
                </div>
                <div className="flex items-center justify-between gap-4 md:justify-end">
                  <span><Money cents={o.invoice?.cents ?? o.totalCents} className="font-medium" /> <span className="text-xs text-muted-foreground">HT</span></span>
                  <Button variant="outline" className="min-w-32" aria-label={`${next ? stepLabel(o) : "Voir"} : ${o.vendor}`} onClick={() => address.push({ commande: o._id })}>{next ? stepLabel(o) : "Voir"}</Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>{d.event.status === "option" ? "Les commandes se créent à la signature du devis." : "Aucun prestataire pour cet événement."}</Nothing>
      )}
      <OrderPanel id={shown} open={!!shown} onClose={() => address.replace({ commande: null })} />
      {fresh ? <OrderForm open start={{ eventId: d.event._id }} onClose={() => setFresh(false)} onSaved={() => setFresh(false)} /> : null}
    </Section>
  );
}

type Item = Dossier["material"][number];
/** Ce qui sort de la réserve, puis ce qui revient. Le retour s'ouvre une fois l'article sorti. */
function Material() {
  const { d, closed } = useDossier();
  const save = useSave(api.dossier.setGear);
  const short = d.material.filter((m) => m.lacking > 0);
  const set = (items: Item[], change: { out?: boolean; back?: boolean; missing?: number }, message?: string) => void save.run({ eventId: d.event._id, stockItemIds: items.map((m) => m._id as Id<"stockItems">), ...change }, message);
  const inside = d.material.filter((m) => !m.out);
  const away = d.material.filter((m) => m.out && !m.back);
  const ready = d.event.status !== "option" && !closed;
  return (
    <Section
      title="Matériel de la réserve"
      description={d.material.length && ready ? (away.length || !inside.length ? `${d.material.filter((m) => m.back).length} articles revenus sur ${d.material.length}` : "Cochez ce qui est sorti de la réserve.") : undefined}
      action={
        !ready || !d.material.length ? undefined : inside.length ? (
          <ActionButton variant="outline" pending={save.pending} onClick={() => set(inside, { out: true }, "Tout est sorti.")}>Tout est sorti</ActionButton>
        ) : away.length ? (
          <ActionButton variant="outline" pending={save.pending} onClick={() => set(away, { back: true }, "Tout est revenu.")}>Tout est revenu</ActionButton>
        ) : undefined
      }
      flush
    >
      {short.length ? (
        <div className="px-5 pb-4">
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>{short.map((m) => `Il manque ${formatQty(m.lacking)} × ${m.name}`).join(". ")}.</AlertTitle>
            <AlertDescription><p>{short.some((m) => m.shared) ? "Plusieurs événements se partagent la réserve ce jour-là. " : ""}<Link href="/materiel">Louer ou ajuster le matériel</Link></p></AlertDescription>
          </Alert>
        </div>
      ) : null}
      {d.material.length ? (
        <ul className="divide-y border-t">
          {d.material.map((m) => (
            <li key={m._id} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-2.5">
              <div className="min-w-0 flex-1 basis-52">
                <p className="break-words"><span className="tnum font-semibold">{formatQty(m.needed)}</span> × <span className="font-medium">{m.name}</span></p>
                <p className="text-muted-foreground">{m.place || "Rangement à préciser"}{m.lacking ? <span className="text-tone-amber">, {formatQty(m.lacking)} en moins ce jour-là</span> : null}</p>
              </div>
              {ready ? (
                <div className="flex flex-wrap items-center gap-x-5">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5"><Checkbox className="size-5 rounded-md" checked={m.out} onCheckedChange={(x) => set([m], { out: x === true })} aria-label={`${m.name} : sorti`} />Sorti</label>
                  <label className={cn("flex min-h-11 items-center gap-2.5", m.out ? "cursor-pointer" : "text-muted-foreground")}><Checkbox className="size-5 rounded-md" checked={m.back} disabled={!m.out} onCheckedChange={(x) => set([m], { back: x === true })} aria-label={`${m.name} : revenu`} />Revenu</label>
                  {m.back ? <Missing key={`${m._id}${m.missing}`} item={m} onSave={(n) => set([m], { missing: n }, n ? `${n} × ${m.name} non revenus.` : "Tout est revenu.")} /> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>Aucun matériel de la réserve pour cet événement.</Nothing>
      )}
    </Section>
  );
}

function Missing({ item, onSave }: { item: Item; onSave: (n: number) => void }) {
  const [n, setN] = useState<number | undefined>(item.missing || undefined);
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-muted-foreground">
      Perdus ou cassés
      <QtyInput qty={n} onQty={setN} className="w-20" placeholder="0" aria-label={`${item.name} : perdus ou cassés`} onBlur={() => (n ?? 0) !== item.missing && Number.isInteger(n ?? 0) && onSave(n ?? 0)} />
    </label>
  );
}
