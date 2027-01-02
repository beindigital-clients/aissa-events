"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ArchiveIcon, ArchiveRestoreIcon, BoxesIcon, CircleAlertIcon, CopyPlusIcon, DownloadIcon, EllipsisIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { CatalogRow } from "@convex/catalog";
import { ActionButton, Choice, EmptyState, Facts, Money, Page, PageHeader, Panel, Pick, Rows, SearchField, Section, matches } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { CATEGORIES, SOURCE_KIND } from "@shared/labels";
import { shortDay } from "@shared/dates";
import { formatQty } from "@shared/money";
import { useAdmin } from "@/features/quotes/parts";
import { FillPanel } from "./fill-panel";
import { ItemForm } from "./item-form";
import { Margin, marginText, plural, rowLink, useAddress, useKept, useOpenings } from "./pieces";

const ALL = "Tout";
/** Sans la marge pour l'équipe. */
const cols = (margin: boolean): string => (margin ? "@3xl:grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_9.5rem_7.5rem_8.5rem]" : "@3xl:grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_9.5rem_7.5rem]");
export const providerOf = (i: CatalogRow): string => (i.parts.length ? `Pack, ${plural(i.parts.length, "élément")}` : i.source === "prestataire" ? (i.vendorName ?? "Prestataire à choisir") : SOURCE_KIND[i.source]);

export function CatalogPage() {
  const all = useQuery(api.catalog.list, {});
  const admin = useAdmin();
  const at = useAddress();
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState(ALL);
  const [filling, setFilling] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const importer = useSave(api.catalog.importCatalogue2026);
  const costs = useSave(api.catalog.setCosts);
  const fiche = at.get("fiche");
  const creating = at.get("nouveau") === "1";
  const editing = !!fiche && at.get("modifier") === "1";
  const formOpen = creating || editing;
  const openings = useOpenings(formOpen);
  const fills = useOpenings(filling);
  const shownId = useKept(fiche);
  const close = () => at.set({ fiche: null, nouveau: null, modifier: null }, "replace");
  const open = (id: string) => at.set({ fiche: id, nouveau: null, modifier: null });
  if (!all) return <Page><Header admin={admin} /><Section flush><Rows n={9} /></Section></Page>;

  const live = all.filter((i) => !i.archivedAt);
  const sold = live.filter((i) => !i.internal);
  const hit = (i: CatalogRow) => (category === ALL || i.category === category) && matches(term, i.name, i.category, i.description, providerOf(i));
  const groups = CATEGORIES.map((c) => ({ c, rows: sold.filter((i) => i.category === c && hit(i)) })).filter((g) => g.rows.length);
  const inner = live.filter((i) => i.internal && hit(i));
  const old = all.filter((i) => i.archivedAt && hit(i));
  const pending = live.filter((i) => i.costPending && !i.parts.length);
  const item = all.find((i) => i._id === shownId) ?? null;
  const categories = [ALL, ...CATEGORIES.filter((c) => sold.some((i) => i.category === c))];

  return (
    <Page>
      <Header admin={admin} quiet={admin && pending.length > 0} onNew={all.length ? () => at.set({ nouveau: "1", fiche: null }) : undefined} />
      {all.length === 0 ? (
        <Section>
          <EmptyState
            icon={BoxesIcon}
            title="Votre catalogue est vide"
            text="Commencez avec les prestations et les prix du catalogue 2026 de votre site. Vous pourrez tout modifier."
            action={<div className="flex flex-wrap justify-center gap-2"><ActionButton icon={DownloadIcon} pending={importer.pending} onClick={() => void importer.run({}, "Catalogue 2026 importé.")}>Importer le catalogue 2026</ActionButton><Button variant="outline" onClick={() => at.set({ nouveau: "1" })}>Créer une prestation</Button></div>}
          />
        </Section>
      ) : (
        <>
          {admin && pending.length ? (
            <Alert variant="warning" className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <CircleAlertIcon />
              <div className="min-w-0 flex-1 basis-64">
                <AlertTitle>{plural(pending.length, "coût")} à renseigner</AlertTitle>
                <AlertDescription>Sans eux, la marge ne peut pas être calculée.</AlertDescription>
              </div>
              <Button onClick={() => setFilling(true)}>Renseigner les coûts</Button>
            </Alert>
          ) : null}
          <div className="@container flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Choice label="Catégorie" value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} className="hidden @5xl:flex" />
              <Pick label="Catégorie" value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c === ALL ? "Toutes les catégories" : c }))} className="bg-card @md:w-64 @5xl:hidden" />
              <SearchField value={term} onChange={setTerm} placeholder="Chercher une prestation" className="sm:w-auto sm:min-w-44 sm:max-w-72 sm:flex-1" />
            </div>
          </div>
          {groups.length ? (
            <Section flush className="@container">
              <div aria-hidden className={cn("hidden gap-x-4 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground @3xl:grid", cols(admin))}>
                <span>Prestation</span><span>Fournie par</span><span className="text-right">Prix TTC</span><span className="text-right">Coût HT</span>{admin ? <span className="text-right">Marge HT</span> : null}
              </div>
              {groups.map((g) => <Group key={g.c} title={g.c} rows={g.rows} onOpen={open} />)}
            </Section>
          ) : (
            <Section><EmptyState icon={SearchXIcon} title="Aucune prestation ne correspond" text="Essayez un autre mot ou une autre catégorie." action={<Button variant="outline" onClick={() => { setTerm(""); setCategory(ALL); }}>Tout afficher</Button>} /></Section>
          )}
          {inner.length ? (
            <Section flush className="@container" title="Éléments internes" description="Comptés dans vos coûts, jamais proposés au client.">
              <Group title="" rows={inner} onOpen={open} />
            </Section>
          ) : null}
          {old.length ? (
            <div className="flex flex-col items-start gap-3">
              <Button variant="ghost" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>{showOld ? "Masquer les archives" : `Voir ${old.length > 1 ? `les ${old.length} prestations archivées` : "la prestation archivée"}`}</Button>
              {showOld ? <Section flush className="@container w-full" title="Archivées"><Group title="" rows={old} onOpen={open} /></Section> : null}
            </div>
          ) : null}
        </>
      )}
      <ItemPanel key={shownId} open={!!fiche && !editing} item={item} onClose={close} onEdit={() => at.set({ modifier: "1" })} onOpen={open} />
      {creating || item ? <ItemForm key={`f${openings}`} open={formOpen} item={creating ? null : item} all={all} onClose={editing ? () => at.set({ modifier: null }, "replace") : close} onSaved={(id) => at.set({ fiche: id, nouveau: null, modifier: null }, "replace")} /> : null}
      <FillPanel
        key={`c${fills}`} open={filling} onClose={() => setFilling(false)} title="Renseigner les coûts" description="Ce que vous payez, hors taxes, pour une unité. Laissez vide ce que vous ne connaissez pas encore." kind="money" pending={costs.pending}
        rows={pending.map((i) => ({ id: i._id, name: i.name, detail: `par ${i.unit}` }))}
        onSave={(values) => void costs.run({ rows: values.map((x) => ({ id: x.id as CatalogRow["_id"], costCents: x.value })) }, values.length > 1 ? "Coûts enregistrés." : "Coût enregistré.").then((ok) => ok && setFilling(false))}
      />
    </Page>
  );
}

const Header = ({ admin, onNew, quiet }: { admin: boolean; onNew?: () => void; quiet?: boolean }) => <PageHeader title="Catalogue" description={admin ? "Prix de vente TTC, coût HT et marge de chaque prestation." : "Prix de vente TTC et coût HT de chaque prestation."} actions={onNew ? <Button variant={quiet ? "outline" : "default"} onClick={onNew}><PlusIcon data-icon="inline-start" />Nouvelle prestation</Button> : undefined} />;

function Group({ title, rows, onOpen }: { title: string; rows: CatalogRow[]; onOpen: (id: string) => void }) {
  const margin = useAdmin();
  return (
    <section aria-label={title || undefined} className="border-b last:border-b-0">
      {title ? <h2 className="bg-muted/60 px-5 py-2 text-xs font-semibold">{title}</h2> : null}
      <ul className="divide-y">
        {rows.map((i) => (
          <li key={i._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 transition-colors hover:bg-muted/50", cols(margin))}>
            <button type="button" onClick={() => onOpen(i._id)} className={rowLink}>{i.name}</button>
            <span className="row-start-2 text-muted-foreground @3xl:row-start-auto">{providerOf(i)}</span>
            <span className="col-start-2 row-start-1 text-right whitespace-nowrap @3xl:col-start-auto @3xl:row-start-auto">{i.internal ? null : <><Money cents={i.priceCents} className="font-medium @3xl:font-normal" /> <span className="text-xs text-muted-foreground">/ {i.unit}</span></>}</span>
            <span className={cn("text-right", i.internal || i.costMissing || !margin ? "col-start-2 row-start-2 @3xl:col-start-auto @3xl:row-start-auto" : "hidden @3xl:block")}>{i.costMissing ? <Badge variant="warning">À renseigner<span className="sr-only"> : coût</span></Badge> : <Money cents={i.unitCostCents} />}</span>
            {!margin ? null : i.internal || i.costMissing || i.marginPct === null ? <span className="hidden @3xl:block" /> : <Margin pct={i.marginPct} className="col-start-2 row-start-2 @3xl:col-start-auto @3xl:row-start-auto" />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ItemPanel({ open, item, onClose, onEdit, onOpen }: { open: boolean; item: CatalogRow | null; onClose: () => void; onEdit: () => void; onOpen: (id: string) => void }) {
  const usage = useQuery(api.catalog.usage, item ? { id: item._id } : "skip");
  const duplicate = useSave(api.catalog.duplicate);
  const archive = useSave(api.catalog.archive);
  if (!item) return <Panel open={open} onClose={onClose} title="Prestation introuvable"><p>Cette prestation n&apos;existe plus. Elle a peut-être été retirée du catalogue.</p></Panel>;
  const archived = !!item.archivedAt;
  const copy = async () => {
    const id = await duplicate.run({ id: item._id }, "Prestation copiée. Changez son nom et son prix.");
    if (id) onOpen(id);
  };
  const store = async () => {
    const done = await archive.run({ id: item._id, archived: !archived }, archived ? "Prestation remise au catalogue." : "Prestation archivée. Les devis existants ne changent pas.");
    if (done !== undefined && !archived) onClose();
  };
  return (
    <Panel
      open={open} onClose={onClose} title={item.name} description={archived ? `${item.category}, archivée` : item.category}
      footer={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions" className="mr-auto"><EllipsisIcon /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => void copy()}><CopyPlusIcon />Dupliquer</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void store()}>{archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}{archived ? "Remettre au catalogue" : "Archiver"}</DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant={item.internal || archived ? "default" : "outline"} onClick={onEdit}>Modifier</Button>
          {item.internal || archived ? null : <Button asChild><Link href={`/devis/nouveau?prestation=${item._id}`}>Ajouter à un devis</Link></Button>}
        </>
      }
    >
      {item.description ? <p className="whitespace-pre-line">{item.description}</p> : null}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {item.internal ? null : <Figure label="Prix TTC"><Money cents={item.priceCents} /></Figure>}
        <Figure label="Coût HT">{item.costMissing ? <Badge variant="warning">À renseigner</Badge> : <Money cents={item.unitCostCents} />}</Figure>
        {item.internal || item.costMissing || item.marginCents === null || item.marginPct === null ? null : <Figure label={`Marge HT, ${item.marginPct} %`}><Money cents={item.marginCents} className={marginText(item.marginPct)} /></Figure>}
      </dl>
      {item.parts.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Composition</h3>
          <ul className="divide-y">
            {item.parts.map((p) => (
              <li key={p.itemId} className="flex items-baseline justify-between gap-4 py-2.5">
                <span className="min-w-0"><span className="tnum">{formatQty(p.qty)}</span> × {p.name}{p.internal ? <span className="text-muted-foreground"> (interne)</span> : null}</span>
                {p.costMissing ? <span className="shrink-0 text-tone-amber">Coût à renseigner</span> : <Money cents={p.costCents} />}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Facts
        items={[
          { label: "Vendue par", value: item.unit },
          { label: "Fournie par", value: item.parts.length ? undefined : item.vendorId ? <Link className="text-primary underline-offset-4 hover:underline" href={`/prestataires/${item.vendorId}`}>{providerOf(item)}</Link> : providerOf(item) },
          { label: "Matériel", value: item.stockItemId && item.stock ? <Link className="text-primary underline-offset-4 hover:underline" href={`/materiel?fiche=${item.stockItemId}`}>{item.stock.toCount ? "Quantité à renseigner" : `${plural(item.stock.available, "disponible")}${item.stock.place ? `, ${item.stock.place}` : ""}`}</Link> : undefined },
          { label: "Comprise dans", value: usage?.packs.length ? usage.packs.map((p) => p.name).join(", ") : undefined },
        ]}
      />
      {usage ? (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Événements à venir</h3>
          {usage.events.length ? (
            <ul className="divide-y">
              {usage.events.map((e) => <li key={e._id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5"><Link href={`/evenements/${e._id}`} className="font-medium text-primary underline-offset-4 hover:underline">{e.name}</Link><span className="text-muted-foreground">{shortDay(e.date)}{e.option ? ", en option" : ""}</span></li>)}
            </ul>
          ) : <p className="text-muted-foreground">Aucun événement à venir ne l&apos;utilise.</p>}
        </section>
      ) : null}
    </Panel>
  );
}
const Figure = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex flex-col gap-1"><dt className="text-muted-foreground">{label}</dt><dd className="text-xl font-semibold tracking-tight">{children}</dd></div>;
