"use client";

/** Prestations d'un devis ou d'une modification, et ce qu'on en déduit : totaux, marge, prestataires à prévenir. */
import { useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, EllipsisIcon, PencilIcon, PlusIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { CatalogRow } from "@convex/catalog";
import type { Draft } from "@convex/quotes";
import { Money, MoneyInput, Panel, Pick, QtyInput, Section } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CatalogPicker } from "@/features/catalog/catalog-picker";
import { marginText } from "@/features/catalog/pieces";
import { cn } from "@/lib/utils";
import { costsOf, lineTotal } from "@shared/catalog";
import { UNITS } from "@shared/labels";
import { formatCents, formatQty, rate, toHt, type Vat } from "@shared/money";

export type Line = Draft["lines"][number];
export type Items = ReadonlyMap<string, CatalogRow>;

export function useItems(): Items | undefined {
  const rows = useQuery(api.catalog.list, {});
  return useMemo(() => (rows ? new Map(rows.map((r) => [r._id as string, r])) : undefined), [rows]);
}
const newKey = (): string => crypto.randomUUID().slice(0, 13);
export const lineFrom = (i: CatalogRow, guests: number): Line => ({ key: newKey(), itemId: i._id, name: i.name, description: i.description, unit: i.unit, qty: i.unit === "personne" ? guests || 1 : 1, priceCents: i.priceCents });
/** Ajoute une prestation : une de plus si elle y est déjà, sauf « par personne », qui suit le nombre d'invités. */
export const addItem = (lines: readonly Line[], i: CatalogRow, guests: number): Line[] => {
  const had = lines.find((l) => l.itemId === i._id);
  return had ? lines.map((l) => (l === had && i.unit !== "personne" ? { ...l, qty: l.qty + 1 } : l)) : [...lines, lineFrom(i, guests)];
};

/**
 * Le nombre d'invités, et les lignes « par personne » qui le suivaient quand on a commencé à taper : un chiffre intermédiaire
 * (4, avant 46) n'emporte pas une autre ligne au passage.
 */
export function useGuests(guests: number, lines: readonly Line[], apply: (guests: number, lines: (l: readonly Line[]) => Line[]) => void) {
  const keys = useRef<ReadonlySet<string>>(new Set());
  return {
    onFocus: () => {
      keys.current = new Set(lines.filter((l) => l.unit === "personne" && l.qty === (guests || 1)).map((l) => l.key));
    },
    onQty: (n: number | undefined) => {
      const to = Math.round(n ?? 0);
      const follow = keys.current;
      apply(to, (all) => all.map((l) => (to > 0 && follow.has(l.key) ? { ...l, qty: to } : l)));
    },
  };
}

const COLS = "@2xl:grid-cols-[minmax(0,1fr)_5.5rem_7.5rem_6.5rem_5rem]";

export function LinesSection({ lines, guests, items, onLines, packs }: { lines: readonly Line[]; guests: number; items: Items | undefined; onLines: (f: (l: readonly Line[]) => Line[]) => void; packs?: boolean }) {
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const patch = (key: string, p: Partial<Line>) => onLines((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (key: string, by: number) =>
    onLines((l) => {
      const at = l.findIndex((x) => x.key === key);
      const next = [...l];
      const [row] = next.splice(at, 1);
      next.splice(at + by, 0, row);
      return next;
    });
  const remove = (line: Line, at: number) => {
    onLines((l) => l.filter((x) => x.key !== line.key));
    toast(`${line.name || "Ligne"} : retiré.`, { duration: 9000, action: { label: "Annuler", onClick: () => onLines((l) => (l.some((x) => x.key === line.key) ? [...l] : [...l.slice(0, at), line, ...l.slice(at)])) } });
  };
  const free = () => {
    const line: Line = { key: newKey(), name: "", unit: "forfait", qty: 1, priceCents: 0 };
    onLines((l) => [...l, line]);
    setEditing(line.key);
  };
  const added = new Map<string, number>();
  for (const l of lines) if (l.itemId) added.set(l.itemId, (added.get(l.itemId) ?? 0) + l.qty);
  const offers = packs && !lines.length && items ? [...items.values()].filter((i) => i.category === "Packs" && !i.internal && !i.archivedAt) : [];
  return (
    <>
      <Section
        title="Prestations" flush className="@container"
        action={<div className="flex flex-wrap gap-2"><Button id="devis-lignes" variant="outline" onClick={free}>Hors catalogue</Button><Button variant="outline" onClick={() => setPicking(true)}><PlusIcon data-icon="inline-start" />Ajouter du catalogue</Button></div>}
      >
        {lines.length ? (
          <>
            <div aria-hidden className={cn("hidden gap-x-3 border-t px-5 py-2.5 text-xs font-medium text-muted-foreground @2xl:grid", COLS)}><span>Désignation</span><span>Quantité</span><span>Prix TTC</span><span className="text-right">Total</span><span /></div>
            <ol className="divide-y border-t">
              {lines.map((l, n) => <Row key={l.key} line={l} n={n} last={n === lines.length - 1} item={l.itemId ? items?.get(l.itemId) : undefined} open={editing === l.key} onOpen={(o) => setEditing(o ? l.key : null)} onPatch={(p) => patch(l.key, p)} onMove={(by) => move(l.key, by)} onRemove={() => remove(l, n)} />)}
            </ol>
          </>
        ) : (
          <div className="flex flex-col gap-4 border-t p-5">
            <p className="text-muted-foreground">{offers.length ? "Partez d'un pack, ou ajoutez des prestations une par une." : "Ajoutez une prestation du catalogue, ou une prestation hors catalogue."}</p>
            {offers.length ? (
              <ul className="grid gap-3 @xl:grid-cols-2">
                {offers.map((i) => (
                  <li key={i._id} className="flex">
                    <button type="button" onClick={() => onLines((l) => addItem(l, i, guests))} className="flex w-full flex-col gap-1 rounded-lg px-4 py-3.5 text-left ring-1 ring-border outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                      <span className="flex w-full items-baseline justify-between gap-4 font-medium"><span>{i.name}</span><Money cents={i.priceCents} /></span>
                      {i.description ? <span className="line-clamp-2 text-muted-foreground">{i.description}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </Section>
      <Panel open={picking} onClose={() => setPicking(false)} title="Ajouter du catalogue" footer={<Button onClick={() => setPicking(false)}>Terminer</Button>}>
        <CatalogPicker added={added} onPick={(i) => onLines((l) => addItem(l, i, guests))} />
      </Panel>
    </>
  );
}

function Row({ line: l, n, last, item, open, onOpen, onPatch, onMove, onRemove }: { line: Line; n: number; last: boolean; item?: CatalogRow; open: boolean; onOpen: (o: boolean) => void; onPatch: (p: Partial<Line>) => void; onMove: (by: number) => void; onRemove: () => void }) {
  const name = l.name.trim() || `Ligne ${n + 1}`;
  // une prestation déjà signée garde la composition que le client a lue
  const parts = l.frozen?.includes ?? item?.parts.filter((p) => !p.internal) ?? [];
  return (
    <li className={cn("grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] items-start gap-x-3 gap-y-3 px-5 py-4", COLS)}>
      <div className="col-span-2 min-w-0 @2xl:col-span-1 @2xl:pt-2">
        {open ? null : (
          <>
            <p className={cn("font-medium wrap-anywhere", !l.name.trim() && "text-tone-copper")}>{l.name.trim() || "Ligne sans nom"}</p>
            {l.description ? <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">{l.description}</p> : null}
            {parts.length ? <p className="mt-1 text-xs text-muted-foreground">Comprend : {parts.map((p) => `${p.qty === 1 ? "" : `${formatQty(p.qty)} × `}${p.name}`).join(", ")}</p> : null}
          </>
        )}
        {open ? <p className="font-medium text-muted-foreground">{l.itemId ? "Texte de la prestation" : "Prestation hors catalogue"}</p> : null}
      </div>
      <div className="col-start-1 row-start-2 @2xl:col-start-auto @2xl:row-start-auto">
        <QtyInput qty={l.qty} onQty={(v) => onPatch({ qty: v ?? 0 })} aria-label={`Quantité, ${name}`} aria-invalid={l.qty <= 0} className="w-full" />
        {l.unit ? <p className="mt-1 text-xs text-muted-foreground">{l.unit}{l.qty >= 2 ? "s" : ""}</p> : null}
      </div>
      <MoneyInput cents={l.priceCents} onCents={(v) => onPatch({ priceCents: v ?? 0 })} aria-label={`Prix TTC, ${name}`} className="col-start-2 row-start-2 @2xl:col-start-auto @2xl:row-start-auto" />
      <Money cents={lineTotal(l)} className="col-start-3 row-start-2 min-w-16 pt-2 text-right font-medium @2xl:col-start-auto @2xl:row-start-auto" />
      <div className="col-start-3 row-start-1 flex justify-end @2xl:col-start-auto @2xl:row-start-auto">
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Options, ${name}`}><EllipsisIcon /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuGroup>
              <DropdownMenuItem className="min-h-10" onSelect={() => onOpen(true)}><PencilIcon />Modifier le texte</DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" disabled={n === 0} onSelect={() => onMove(-1)}><ArrowUpIcon />Monter</DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" disabled={last} onSelect={() => onMove(1)}><ArrowDownIcon />Descendre</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon" aria-label={`Retirer, ${name}`} onClick={onRemove}><XIcon /></Button>
      </div>
      {open ? <LineText line={l} onPatch={onPatch} onDone={() => onOpen(false)} /> : null}
    </li>
  );
}

const NOBODY = "maison";
function LineText({ line: l, onPatch, onDone }: { line: Line; onPatch: (p: Partial<Line>) => void; onDone: () => void }) {
  const vendors = useQuery(api.vendors.list, l.itemId ? "skip" : {});
  const id = `ligne-${l.key}`;
  return (
    <div className="col-span-full flex flex-col gap-4">
      <Field><FieldLabel htmlFor={`${id}-n`}>Nom</FieldLabel><Input id={`${id}-n`} autoFocus value={l.name} maxLength={160} onChange={(e) => onPatch({ name: e.target.value })} placeholder="Par exemple : Location de vaisselle" /></Field>
      <Field><FieldLabel htmlFor={`${id}-d`}>Description, lue par le client</FieldLabel><Textarea id={`${id}-d`} rows={2} maxLength={1000} value={l.description ?? ""} onChange={(e) => onPatch({ description: e.target.value || undefined })} /></Field>
      {l.itemId ? null : (
        <div className="grid gap-4 @md:grid-cols-3">
          <Field><FieldLabel htmlFor={`${id}-u`}>Unité</FieldLabel><Pick id={`${id}-u`} value={l.unit} onChange={(unit: string) => onPatch({ unit })} options={UNITS as readonly string[]} /></Field>
          <Field><FieldLabel htmlFor={`${id}-c`}>Votre coût HT, par unité</FieldLabel><MoneyInput id={`${id}-c`} cents={l.costCents} onCents={(costCents) => onPatch({ costCents })} /></Field>
          <Field><FieldLabel htmlFor={`${id}-v`}>Fournie par</FieldLabel><Pick id={`${id}-v`} value={l.vendorId ?? NOBODY} onChange={(v: string) => onPatch({ vendorId: v === NOBODY ? undefined : (v as Id<"vendors">) })} options={[{ value: NOBODY, label: "Aïssa Events" }, ...(vendors ?? []).filter((v) => !v.archived || v._id === l.vendorId).map((v) => ({ value: v._id as string, label: v.name }))]} /></Field>
        </div>
      )}
      <Button variant="outline" className="self-start" onClick={onDone}>Terminé</Button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ marge

const names = (items: Items): Map<string, string> => new Map([...items.values()].flatMap((i) => (i.vendorId && i.vendorName ? [[i.vendorId as string, i.vendorName] as const] : [])));
/** Coût de chaque prestataire pour ces lignes, du plus élevé au plus faible. */
export function useVendorCosts(lines: readonly Line[], items: Items | undefined) {
  const vendors = useQuery(api.vendors.list, lines.some((l) => l.vendorId) ? {} : "skip");
  return useMemo(() => {
    if (!items) return null;
    const costs = costsOf(lines, items);
    const name = names(items);
    vendors?.forEach((v) => name.set(v._id, v.name));
    return { ...costs, vendors: costs.vendors.map((v) => ({ ...v, name: name.get(v.vendorId) ?? "Prestataire" })).sort((a, b) => b.cents - a.cents), missing: lines.filter((l) => (l.itemId ? items.get(l.itemId)?.costMissing : l.costCents === undefined && l.priceCents > 0)).map((l) => l.name || "Ligne sans nom") };
  }, [lines, items, vendors]);
}
export type VendorCosts = NonNullable<ReturnType<typeof useVendorCosts>>;

/** Marge prévue : jamais montrée au client. */
export function MarginBox({ costs, totalCents, vat }: { costs: VendorCosts; totalCents: number; vat: Vat }) {
  const ht = toHt(totalCents, vat);
  const margin = ht - costs.totalCents;
  const pct = rate(margin, ht);
  const tone = marginText(pct);
  return (
    <section aria-labelledby="devis-marge" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3"><h2 id="devis-marge" className="font-semibold">Marge prévue</h2><span className="text-xs text-muted-foreground">Visible par vous seule</span></div>
      <p className={cn("flex items-baseline justify-between gap-3", tone)}><Money cents={margin} className="text-xl font-semibold" /><span className="tnum font-medium">{pct < 0 ? `−\u202f${-pct}` : pct}&nbsp;%</span></p>
      <div aria-hidden className={cn("h-1.5 overflow-hidden rounded-full bg-secondary", tone)}><div className="h-full rounded-full bg-current transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>
      {costs.missing.length ? <p className="text-tone-amber wrap-anywhere">Coût inconnu : {costs.missing.join(", ")}. La marge réelle sera plus basse.</p> : null}
      <Collapsible>
        <CollapsibleTrigger className="group flex min-h-10 w-full items-center justify-between gap-3 rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Coût prévu : {formatCents(costs.totalCents)} HT<ChevronDownIcon aria-hidden className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" /></CollapsibleTrigger>
        <CollapsibleContent>
          <dl className="flex flex-col gap-1.5 pt-1">
            {costs.vendors.map((v) => <div key={v.vendorId} className="flex justify-between gap-4"><dt className="min-w-0 text-muted-foreground wrap-anywhere">{v.name}</dt><dd><Money cents={v.cents} /></dd></div>)}
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Lieu, matériel et personnel de la maison</dt><dd><Money cents={costs.internalCents} /></dd></div>
          </dl>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
/** Une ligne du récapitulatif. */
export const Sum = ({ label, cents, sign, strong }: { label: string; cents: number; sign?: boolean; strong?: boolean }) => (
  <div className={cn("flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0", strong && "font-medium")}><dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt><dd><Money cents={cents} sign={sign} /></dd></div>
);
