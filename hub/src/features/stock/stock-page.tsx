"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveIcon, ArchiveRestoreIcon, CircleAlertIcon, EllipsisIcon, MinusIcon, PackageIcon, PlusIcon, SearchXIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ActionButton, Choice, EmptyState, Facts, MoneyInput, Page, PageHeader, Panel, Pick, QtyInput, Rows, SearchField, Section, StatusBadge, matches } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { longDay, shortDay } from "@shared/dates";
import { ORDER_STATUS } from "@shared/labels";
import { formatCents, formatQty } from "@shared/money";
import { FillPanel } from "@/features/catalog/fill-panel";
import { FormPanel, plural, rowLink, useAddress, useKept, useOpenings } from "@/features/catalog/pieces";
import { OrderPanel } from "@/features/orders/order-panel";
import { StockForm, type Renter } from "./stock-form";

type Full = FunctionReturnType<typeof api.stock.list>;
type Item = Full["items"][number];
type Lack = Full["shortages"][number];
/** Au-delà, le détail de l'article montre la suite. */
const MAX_DAYS = 5;
const link = "rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

export function StockPage() {
  const d = useQuery(api.stock.list, {});
  const at = useAddress();
  const [term, setTerm] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [counting, setCounting] = useState(false);
  const [lack, setLack] = useState<Lack | null>(null);
  const rent = useSave(api.stock.rent);
  const counts = useSave(api.stock.setCounts);
  const [renting, setRenting] = useState("");
  const fiche = at.get("fiche");
  const order = at.get("commande");
  const creating = at.get("nouveau") === "1";
  const editing = !!fiche && at.get("modifier") === "1";
  const shownId = useKept(fiche);
  const shownLack = useKept(lack);
  const forms = useOpenings(creating || editing);
  const fills = useOpenings(counting);
  const rents = useOpenings(!!lack);
  const close = () => at.set({ fiche: null, nouveau: null, modifier: null }, "replace");
  const header = <PageHeader title="Matériel" description="Ce que vous possédez, et ce que demandent les prochains événements." actions={<Button variant={d?.shortages.length || d?.items.some((i) => i.toCount) ? "outline" : "default"} onClick={() => at.set({ nouveau: "1", fiche: null })}><PlusIcon data-icon="inline-start" />Nouvel article</Button>} />;
  if (!d) return <Page>{header}<Section flush><Rows n={9} /></Section></Page>;

  const live = d.items.filter((i) => !i.archivedAt);
  const old = d.items.filter((i) => i.archivedAt);
  const rows = live.filter((i) => matches(term, i.name, i.category, i.place));
  const toCount = live.filter((i) => i.toCount);
  const item = d.items.find((i) => i._id === shownId) ?? null;
  const days = d.days.map((x, n) => ({ ...x, n })).slice(0, MAX_DAYS);
  /** Loueur et prix connus : la commande se crée tout de suite. Sinon, on les demande. */
  const start = async (l: Lack) => {
    if (!l.rentVendorId || l.rentCents === undefined || !d.vendors.some((x) => x._id === l.rentVendorId)) return setLack(l);
    setRenting(l.stockItemId + l.date);
    const id = await rent.run({ id: l.stockItemId as Id<"stockItems">, date: l.date }, "Commande de location préparée. Il reste à l'envoyer.");
    setRenting("");
    if (id) at.set({ commande: id, fiche: null });
  };
  return (
    <Page>
      {header}
      {d.shortages.map((l) => (
        <Alert key={l.stockItemId + l.date} variant="danger" className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <TriangleAlertIcon />
          <div className="min-w-0 flex-1 basis-64">
            <AlertTitle>Il manque {l.missing} × {l.name}</AlertTitle>
            <AlertDescription>{l.events.join(" et ")}, {longDay(l.date, false)} : {formatQty(l.needed)} demandés, {formatQty(l.available)} disponibles.</AlertDescription>
          </div>
          <ActionButton pending={renting === l.stockItemId + l.date} disabled={!!renting} onClick={() => void start(l)} aria-label={`Louer ce qui manque, ${l.name}`}>Louer ce qui manque</ActionButton>
        </Alert>
      ))}
      {toCount.length ? (
        <Alert variant="warning" className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <CircleAlertIcon />
          <div className="min-w-0 flex-1 basis-64"><AlertTitle>{plural(toCount.length, "quantité")} à renseigner</AlertTitle><AlertDescription>Le hub ne peut pas encore vous prévenir d&apos;un manque pour {toCount.length > 1 ? "ces articles" : "cet article"}.</AlertDescription></div>
          <Button variant={d.shortages.length ? "outline" : "default"} onClick={() => setCounting(true)}>Renseigner les quantités</Button>
        </Alert>
      ) : null}
      {d.items.length === 0 ? (
        <Section><EmptyState icon={PackageIcon} title="Aucun matériel enregistré" text="Ajoutez vos chaises, vos tables, votre vaisselle. Le hub vérifiera que vous en avez assez pour chaque événement." /></Section>
      ) : (
        <>
          <SearchField value={term} onChange={setTerm} placeholder="Chercher un article" className="sm:ml-auto" />
          {rows.length ? <Inventory rows={rows} days={days} onOpen={(id) => at.set({ fiche: id })} /> : <Section><EmptyState icon={SearchXIcon} title={term ? "Aucun article ne correspond" : "Tous vos articles sont archivés"} action={term ? <Button variant="outline" onClick={() => setTerm("")}>Tout afficher</Button> : undefined} /></Section>}
          {d.days.length > MAX_DAYS ? <p className="text-muted-foreground">Le tableau montre les {MAX_DAYS} prochaines dates. Ouvrez un article pour voir les suivantes.</p> : null}
          {old.length ? (
            <div className="flex flex-col items-start gap-3">
              <Button variant="ghost" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>{showOld ? "Masquer les archives" : `Voir ${old.length > 1 ? `les ${old.length} articles archivés` : "l'article archivé"}`}</Button>
              {showOld ? <Section flush title="Archivés" className="w-full"><ul className="divide-y border-t">{old.map((i) => <li key={i._id} className="relative flex justify-between gap-4 px-5 py-3 hover:bg-muted/50"><button type="button" className={rowLink} onClick={() => at.set({ fiche: i._id })}>{i.name}</button><span className="tnum">{i.owned}</span></li>)}</ul></Section> : null}
            </div>
          ) : null}
        </>
      )}
      <ItemPanel key={shownId} open={!!fiche && !editing} item={item} onClose={close} onEdit={() => at.set({ modifier: "1" })} onOrder={(id) => at.set({ commande: id, fiche: null })} />
      {creating || item ? <StockForm key={`f${forms}`} open={creating || editing} item={creating ? null : item} vendors={d.vendors} onClose={editing ? () => at.set({ modifier: null }, "replace") : close} onSaved={(id) => at.set({ fiche: id, nouveau: null, modifier: null }, "replace")} /> : null}
      {shownLack ? <RentForm key={`r${rents}`} open={!!lack} lack={shownLack} vendors={d.vendors} onClose={() => setLack(null)} onDone={(id) => { setLack(null); at.set({ commande: id, fiche: null }); }} /> : null}
      <FillPanel
        key={`c${fills}`} open={counting} onClose={() => setCounting(false)} title="Renseigner les quantités" description="Combien vous en possédez, articles abîmés compris. Laissez vide ce que vous n'avez pas encore compté." kind="qty" pending={counts.pending}
        rows={toCount.map((i) => ({ id: i._id, name: i.name, detail: i.category }))}
        onSave={(v) => void counts.run({ rows: v.map((x) => ({ id: x.id as Id<"stockItems">, owned: x.value })) }, v.length > 1 ? "Quantités enregistrées." : "Quantité enregistrée.").then((ok) => ok && setCounting(false))}
      />
      <OrderPanel id={order} open={!!order} onClose={() => at.set({ commande: null }, "replace")} />
    </Page>
  );
}

/** Tableau sur grand écran ; une ligne par article sur petit écran. */
function Inventory({ rows, days, onOpen }: { rows: Item[]; days: (Full["days"][number] & { n: number })[]; onOpen: (id: string) => void }) {
  return (
    <Section flush className="@container">
      <div className="hidden @4xl:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Article</TableHead><TableHead>Rangement</TableHead><TableHead className="text-center">Possédé</TableHead><TableHead className="text-right">Abîmé</TableHead><TableHead className="text-right">Disponible</TableHead>
              {days.map((x) => <TableHead key={x.date} className="text-center" title={x.events.join(", ")}>{shortDay(x.date)}<span className="sr-only"> : {x.events.join(", ")}</span>{x.option ? <span className="block font-normal">option</span> : null}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((i) => (
              <TableRow key={i._id}>
                <TableCell className="relative font-medium"><button type="button" onClick={() => onOpen(i._id)} className={rowLink}>{i.name}</button></TableCell>
                <TableCell className="text-muted-foreground">{i.place}</TableCell>
                <TableCell className="py-1.5"><Stepper item={i} /></TableCell>
                <TableCell className="tnum text-right text-muted-foreground">{i.broken || null}</TableCell>
                <TableCell className="tnum text-right font-semibold">{i.toCount ? <Badge variant="warning">À compter</Badge> : i.available}</TableCell>
                {days.map((x) => <TableCell key={x.date} className="px-1.5 text-center"><Need need={i.needs[x.n]} available={i.available} counted={!i.toCount} /></TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y @4xl:hidden">
        {rows.map((i) => {
          const missing = i.needs.find((n) => n.missing > 0);
          return (
            <li key={i._id} className="relative flex items-center justify-between gap-4 px-5 py-3">
              <span className="flex min-w-0 flex-col items-start">
                <button type="button" onClick={() => onOpen(i._id)} className={rowLink}>{i.name}</button>
                <span className="text-xs text-muted-foreground">{[i.toCount ? "Quantité à renseigner" : plural(i.available, "disponible"), i.broken ? plural(i.broken, "abîmé") : "", i.place].filter(Boolean).join(", ")}</span>
                {missing ? <span className="text-xs font-medium text-tone-copper">Il en manque {missing.missing} le {shortDay(missing.date)}</span> : null}
              </span>
              <Stepper item={i} />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Need({ need, available, counted }: { need: Item["needs"][number]; available: number; counted: boolean }) {
  const n = need.needed || need.optional;
  if (!n) return <span className="sr-only">Aucun besoin</span>;
  const firm = need.needed > 0;
  const tight = firm && counted && !need.missing && n > available * 0.8;
  const tip = need.missing ? `Il en manque ${need.missing}` : need.rented ? `${need.rented} en location` : firm ? "Disponible" : "Événement en option";
  return (
    <span title={tip} className={cn("tnum block rounded-md px-2 py-1.5", need.missing ? "bg-tone-copper-soft font-semibold text-tone-copper" : tight ? "bg-tone-amber-soft font-medium text-tone-amber" : !firm && "text-muted-foreground")}>
      {formatQty(n)}<span className="sr-only">, {tip}</span>
    </span>
  );
}

function Stepper({ item }: { item: Item }) {
  const adjust = useSave(api.stock.adjust);
  return (
    <span className="relative z-10 flex items-center justify-center gap-0.5">
      <Button variant="ghost" size="icon" aria-label={`Retirer un : ${item.name}`} disabled={item.owned <= item.broken} onClick={() => void adjust.run({ id: item._id, by: -1 })}><MinusIcon /></Button>
      <span aria-live="polite" className="tnum min-w-8 text-center font-medium">{item.owned}</span>
      <Button variant="ghost" size="icon" aria-label={`Ajouter un : ${item.name}`} onClick={() => void adjust.run({ id: item._id, by: 1 })}><PlusIcon /></Button>
    </span>
  );
}

type Move = "abime" | "repare" | "rebut";
const MOVES: Record<Move, { label: string; done: (n: number) => string }> = {
  abime: { label: "Abîmé", done: (n) => `${plural(n, "article")} ${n > 1 ? "notés abîmés" : "noté abîmé"}.` },
  repare: { label: "Réparé", done: (n) => `${plural(n, "article")} de nouveau ${n > 1 ? "disponibles" : "disponible"}.` },
  rebut: { label: "Jeté", done: (n) => `${plural(n, "article")} ${n > 1 ? "retirés" : "retiré"} de votre matériel.` },
};

function ItemPanel({ open, item, onClose, onEdit, onOrder }: { open: boolean; item: Item | null; onClose: () => void; onEdit: () => void; onOrder: (id: string) => void }) {
  const history = useQuery(api.stock.history, item ? { id: item._id } : "skip");
  const archive = useSave(api.stock.archive);
  const condition = useSave(api.stock.condition);
  const [move, setMove] = useState<Move>("abime");
  const [qty, setQty] = useState<number | undefined>(1);
  if (!item) return <Panel open={open} onClose={onClose} title="Article introuvable"><p>Cet article n&apos;existe plus.</p></Panel>;
  const archived = !!item.archivedAt;
  const moves = (item.broken ? ["abime", "repare", "rebut"] : ["abime"]) as Move[];
  const current = moves.includes(move) ? move : "abime";
  const needs = item.needs.filter((n) => n.events.length);
  const apply = async () => {
    if (!qty) return;
    const ok = await condition.run({ id: item._id, move: current, qty }, MOVES[current].done(qty));
    if (ok !== undefined) setQty(1);
  };
  const store = async () => {
    const ok = await archive.run({ id: item._id, archived: !archived }, archived ? "Article remis dans le matériel." : "Article archivé.");
    if (ok !== undefined && !archived) onClose();
  };
  return (
    <Panel
      open={open} onClose={onClose} title={item.name} description={[item.category, item.place, archived ? "archivé" : ""].filter(Boolean).join(", ")}
      footer={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions" className="mr-auto"><EllipsisIcon /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60"><DropdownMenuGroup><DropdownMenuItem onSelect={() => void store()}>{archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}{archived ? "Remettre dans le matériel" : "Archiver"}</DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={onEdit}>{item.toCount ? "Renseigner la quantité" : "Modifier"}</Button>
        </>
      }
    >
      {item.toCount ? <StatusBadge label="Quantité à renseigner" tone="warning" /> : (
        <dl className="grid grid-cols-3 gap-4">
          {([["Possédé", item.owned], ["Abîmé", item.broken], ["Disponible", item.available]] as const).map(([k, v]) => <div key={k} className="flex flex-col gap-1"><dt className="text-muted-foreground">{k}</dt><dd className="tnum text-xl font-semibold">{v}</dd></div>)}
        </dl>
      )}
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">Besoins à venir</h3>
        {needs.length ? (
          <ul className="divide-y">
            {needs.map((n) => (
              <li key={n.date} className="flex flex-col gap-1 py-2.5">
                {n.events.map((e) => <span key={e._id} className="flex items-baseline justify-between gap-4"><span className="min-w-0"><Link href={`/evenements/${e._id}`} className={link}>{e.name}</Link><span className="text-muted-foreground">, {shortDay(n.date)}{e.option ? ", en option" : ""}</span></span><span className="tnum font-medium">{formatQty(e.qty)}</span></span>)}
                {n.missing ? <span className="font-medium text-tone-copper">Il en manque {n.missing}</span> : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground">Aucun événement à venir n&apos;en demande.</p>}
      </section>
      {item.toCount || archived || item.owned === 0 ? null : (
        <section className="flex flex-col gap-3">
          <h3 className="font-semibold">Signaler un changement</h3>
          <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void apply(); }}>
            {moves.length > 1 ? <Choice label="Changement" value={current} onChange={setMove} options={moves.map((m) => ({ value: m, label: MOVES[m].label }))} /> : null}
            <QtyInput qty={qty} onQty={setQty} aria-label="Nombre d'articles" className="w-20" />
            <ActionButton type="submit" variant="outline" pending={condition.pending} disabled={!qty}>{moves.length > 1 ? "Enregistrer" : "Signaler abîmé"}</ActionButton>
          </form>
        </section>
      )}
      {item.rentals.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Locations</h3>
          <ul className="divide-y">{item.rentals.map((r) => <li key={r._id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><button type="button" onClick={() => onOrder(r._id)} className={link}>{r.qty} en location{r.neededOn ? `, ${shortDay(r.neededOn)}` : ""}</button><StatusBadge {...ORDER_STATUS[r.status]} /></li>)}</ul>
        </section>
      ) : null}
      <Facts
        items={[
          { label: "Rangement", value: item.place || <span className="font-normal text-muted-foreground">À renseigner</span> },
          { label: "Loueur", value: item.rentVendorId && item.rentVendorName ? <Link href={`/prestataires/${item.rentVendorId}`} className={link}>{item.rentVendorName}</Link> : undefined },
          { label: "Prix de location HT", value: item.rentCents === undefined ? undefined : formatCents(item.rentCents) },
          { label: "Au catalogue", value: item.usedBy.length ? item.usedBy.map((u, n) => <span key={u._id}>{n ? ", " : ""}<Link href={`/catalogue?fiche=${u._id}`} className={link}>{u.name}</Link></span>) : undefined },
        ]}
      />
      {item.notes ? <p className="whitespace-pre-line text-muted-foreground">{item.notes}</p> : null}
      {history?.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Dernières sorties</h3>
          <ul className="divide-y">{history.map((g) => <li key={g._id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5"><span><Link href={`/evenements/${g.event._id}`} className={link}>{g.event.name}</Link><span className="text-muted-foreground">, {shortDay(g.event.date)}</span></span><span className={g.missing ? "font-medium text-tone-copper" : "text-muted-foreground"}>{g.missing ? `${plural(g.missing, "manquant")} au retour` : g.back ? "Revenu" : "Sorti"}</span></li>)}</ul>
        </section>
      ) : null}
    </Panel>
  );
}

function RentForm({ open, lack, vendors, onClose, onDone }: { open: boolean; lack: Lack; vendors: Renter[]; onClose: () => void; onDone: (id: string) => void }) {
  const rent = useSave(api.stock.rent);
  const [vendorId, setVendor] = useState<string>(vendors.find((x) => x._id === lack.rentVendorId)?._id ?? vendors.find((x) => x.trade === "Matériel")?._id ?? "");
  const [cents, setCents] = useState(lack.rentCents);
  const [tried, setTried] = useState(false);
  const save = async () => {
    setTried(true);
    if (!vendorId || cents === undefined) return;
    const id = await rent.run({ id: lack.stockItemId as Id<"stockItems">, date: lack.date, vendorId: vendorId as Id<"vendors">, unitCents: cents }, "Commande de location préparée. Il reste à l'envoyer.");
    if (id) onDone(id);
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void save()} title={`Louer ${lack.missing} × ${lack.name}`} description={`${lack.events.join(" et ")}, ${longDay(lack.date, false)}`} submit="Préparer la commande" pending={rent.pending}>
      {vendors.length ? (
        <FieldGroup>
          <Field data-invalid={(tried && !vendorId) || undefined}>
            <FieldLabel htmlFor="r-vendor">Loueur</FieldLabel>
            <Pick id="r-vendor" value={vendorId || undefined} onChange={setVendor} options={vendors.map((x) => ({ value: x._id as string, label: `${x.name}, ${x.trade.toLowerCase()}` }))} invalid={tried && !vendorId} />
            <FieldError>{tried && !vendorId ? "Choisissez chez qui louer." : null}</FieldError>
          </Field>
          <Field data-invalid={(tried && cents === undefined) || undefined}>
            <FieldLabel htmlFor="r-cents">Prix HT pour une pièce</FieldLabel>
            <MoneyInput id="r-cents" cents={cents} onCents={setCents} aria-invalid={tried && cents === undefined} />
            <FieldError>{tried && cents === undefined ? "Indiquez le prix. Zéro s'il n'est pas encore connu." : null}</FieldError>
          </Field>
          {cents !== undefined ? <p>Total : <strong className="tnum font-semibold">{formatCents(cents * lack.missing)} HT</strong></p> : null}
        </FieldGroup>
      ) : <p>Votre carnet est vide. <Link href="/prestataires?nouveau=1" className={link}>Ajoutez d&apos;abord un loueur</Link>.</p>}
    </FormPanel>
  );
}
