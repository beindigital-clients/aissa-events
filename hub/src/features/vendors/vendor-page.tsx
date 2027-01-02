"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveIcon, ArchiveRestoreIcon, ContactIcon, EllipsisIcon, MailIcon, PencilIcon, PhoneIcon, PlusIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Confirm, EmptyState, Facts, Initials, Money, Page, PageHeader, Rows, Section, Stats, StatusBadge } from "@/components/kit";
import { Crumb } from "@/components/shell/crumb";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { mailHref, telHref } from "@shared/contact";
import { dayInParis, shortDay } from "@shared/dates";
import { VENDOR_DOC } from "@shared/labels";
import { formatCents, formatQty } from "@shared/money";
import { FileLink, Margin, plural, rowLink, useAddress, useKept, useOpenings } from "@/features/catalog/pieces";
import { OrderForm } from "@/features/orders/order-form";
import { OrderPanel, orderLabel } from "@/features/orders/order-panel";
import { AskDocPanel, DocForm, type DocKind } from "./doc-panels";
import { VendorForm } from "./vendor-form";

type Full = NonNullable<FunctionReturnType<typeof api.vendors.get>>;
const MISSION = "@2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_6.5rem_11.5rem]";

/** Fiche complète d'un prestataire. */
export function VendorPage({ id }: { id: string }) {
  const d = useQuery(api.vendors.get, { id });
  const at = useAddress();
  const archive = useSave(api.vendors.archive);
  const [asking, setAsking] = useState(false);
  const editing = at.get("modifier") === "1";
  const ordering = at.get("commande") === "1";
  const edits = useOpenings(editing);
  const orders = useOpenings(ordering);
  const fiche = at.get("fiche");
  if (d === undefined) return <Page><Rows n={8} className="p-0" /></Page>;
  if (d === null) return <Page><Section><EmptyState icon={ContactIcon} title="Ce prestataire n'existe plus" action={<Button asChild><Link href="/prestataires">Voir le carnet</Link></Button>} /></Section></Page>;
  const { vendor: x } = d;
  const archived = !!x.archivedAt;
  const setArchived = (on: boolean) => void archive.run({ id: x._id, archived: on }, on ? `${x.name} est archivé.` : `${x.name} est de retour dans le carnet.`);
  const ties = [d.openCount ? plural(d.openCount, "commande en cours", "commandes en cours") : "", d.rates.length ? plural(d.rates.length, "prestation du catalogue", "prestations du catalogue") : ""].filter(Boolean).join(" et ");
  return (
    <Page>
      <Crumb label={x.name} />
      <PageHeader
        title={<span className="flex items-center gap-4"><Initials name={x.name} className="size-12 max-sm:hidden" />{x.name}</span>}
        description={[x.trade, x.city, x.contactName].filter(Boolean).join(", ")}
        badge={<StatusBadge {...d.paperwork} />}
        actions={
          <>
            {x.phone ? <Button variant="outline" asChild><a href={telHref(x.phone)} aria-label={`Appeler le ${x.phone}`}><PhoneIcon data-icon="inline-start" />{x.phone}</a></Button> : null}
            {x.email ? <Button variant="outline" asChild><a href={mailHref(x.email)} aria-label={`Écrire à ${x.email}`}><MailIcon data-icon="inline-start" />Écrire</a></Button> : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions"><EllipsisIcon /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => at.set({ modifier: "1" })}><PencilIcon />Modifier la fiche</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => (archived ? setArchived(false) : ties ? setAsking(true) : setArchived(true))}>{archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}{archived ? "Remettre au carnet" : "Archiver"}</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {archived ? null : <Button onClick={() => at.set({ commande: "1" })}><PlusIcon data-icon="inline-start" />Nouvelle commande</Button>}
          </>
        }
      />
      {archived ? (
        <Alert className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <ArchiveIcon />
          <div className="min-w-0 flex-1 basis-56"><AlertTitle>Prestataire archivé</AlertTitle><AlertDescription>Il n&apos;est plus proposé dans les commandes et le catalogue.</AlertDescription></div>
          <Button variant="outline" onClick={() => setArchived(false)}>Remettre au carnet</Button>
        </Alert>
      ) : null}
      <Stats
        items={[
          { label: "Commandes en cours", value: d.openCount },
          { label: "Commandé, HT", value: formatCents(d.orderedCents) },
          { label: "À payer, HT", value: formatCents(d.toPayCents), href: d.toPayCents ? `/achats?etape=a-payer&prestataire=${x._id}` : undefined },
          { label: "Votre note sur 5", value: x.rating === undefined ? <span className="text-base font-normal text-muted-foreground">À donner</span> : formatQty(x.rating) },
        ]}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Missions title="Missions à venir" rows={d.upcoming} empty="Aucune mission à venir." onOpen={(o) => at.set({ fiche: o })} />
          {d.past.length ? <Missions title="Missions passées" rows={d.past} empty="" onOpen={(o) => at.set({ fiche: o })} /> : null}
          <Rates rows={d.rates} />
          {d.expenses.length ? (
            <Section title="Autres dépenses" flush>
              <ul className="divide-y border-t">{d.expenses.map((e) => <li key={e._id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-3"><span className="min-w-0"><span className="font-medium">{e.label}</span><span className="block text-xs text-muted-foreground">{e.category}, {shortDay(e.on)}</span></span><Money cents={e.cents} /></li>)}</ul>
            </Section>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Documents d={d} />
          <Section title="Conditions" action={<Button variant="outline" onClick={() => at.set({ modifier: "1" })}>Modifier</Button>}>
            {x.depositTerms || x.payTerms || x.leadTime ? <Facts items={[{ label: "Acompte", value: x.depositTerms }, { label: "Paiement", value: x.payTerms }, { label: "Délai", value: x.leadTime }]} /> : <p className="text-muted-foreground">Acompte, délai de paiement et délai de commande à renseigner.</p>}
          </Section>
          <Section title="Coordonnées et notes">
            <div className="flex flex-col gap-4">
              <Facts items={[{ label: "Contact", value: x.contactName }, { label: "Téléphone", value: x.phone }, { label: "E-mail", value: x.email ? <span className="[overflow-wrap:anywhere]">{x.email}</span> : <span className="font-normal text-muted-foreground">À renseigner</span> }, { label: "Adresse", value: x.address }, { label: "SIRET", value: x.siret }]} />
              {x.notes ? <p className="border-t pt-4 whitespace-pre-line">{x.notes}</p> : null}
            </div>
          </Section>
        </div>
      </div>
      <OrderPanel id={fiche} open={!!fiche} onClose={() => at.set({ fiche: null }, "replace")} />
      <OrderForm key={`o${orders}`} open={ordering} start={{ vendorId: x._id }} onClose={() => at.set({ commande: null }, "replace")} onSaved={(o) => at.set({ commande: null, fiche: o }, "replace")} />
      <VendorForm key={`v${edits}`} open={editing} vendor={x} onClose={() => at.set({ modifier: null }, "replace")} onSaved={() => at.set({ modifier: null }, "replace")} />
      <Confirm open={asking} onOpenChange={setAsking} title={`Archiver ${x.name} ?`} text={`Il reste ${ties} à son nom. Elles ne changent pas, mais il ne sera plus proposé ailleurs.`} confirm="Archiver" onConfirm={() => setArchived(true)} />
    </Page>
  );
}

function Missions({ title, rows, empty, onOpen }: { title: string; rows: Full["upcoming"]; empty: string; onOpen: (id: string) => void }) {
  return (
    <Section title={title} flush className="@container">
      {rows.length ? (
        <ul className="divide-y border-t">
          {rows.map((m) => (
            <li key={m._id} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3 transition-colors hover:bg-muted/50", MISSION)}>
              <span className="flex min-w-0 flex-col items-start"><button type="button" onClick={() => onOpen(m._id)} className={rowLink}>{m.event?.name ?? `Commande ${m.number}`}</button>{m.neededOn ? <span className="text-xs text-muted-foreground">{shortDay(m.neededOn)}</span> : null}</span>
              <span className="line-clamp-2 min-w-0 text-muted-foreground @max-2xl:col-span-2 @max-2xl:row-start-2">{m.title}</span>
              <Money cents={m.cents} className="text-right" />
              <span><StatusBadge {...orderLabel(m)} /></span>
            </li>
          ))}
        </ul>
      ) : <p className="px-5 pb-5 text-muted-foreground">{empty}</p>}
    </Section>
  );
}

function Rates({ rows }: { rows: Full["rates"] }) {
  return (
    <Section title="Tarifs convenus" flush className="@container" description={rows.length ? undefined : "Aucun tarif. Dans le catalogue, choisissez ce prestataire sur ses prestations."}>
      {rows.length ? (
        <ul className="divide-y border-t">
          {rows.map((i) => (
            <li key={i._id} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 transition-colors hover:bg-muted/50 @2xl:grid-cols-[minmax(0,1fr)_9.5rem_7.5rem_8.5rem]">
              <Link href={`/catalogue?fiche=${i._id}`} className={rowLink}>{i.name}</Link>
              <span className="text-right whitespace-nowrap">{i.costMissing ? <Badge variant="warning">Coût à renseigner</Badge> : <><Money cents={i.unitCostCents} className="font-medium" /> <span className="text-xs text-muted-foreground">HT / {i.unit}</span></>}</span>
              <span className="text-muted-foreground @2xl:text-right"><span className="@2xl:sr-only">Vendu </span><Money cents={i.priceCents} /> <span className="text-xs">TTC</span></span>
              {i.costMissing || i.marginPct === null ? <span /> : <Margin pct={i.marginPct} />}
            </li>
          ))}
        </ul>
      ) : <div className="pb-2" />}
    </Section>
  );
}

function Documents({ d }: { d: Full }) {
  const remove = useSave(api.vendors.removeDoc);
  const [form, setForm] = useState<{ doc?: Full["docs"][number]; kind?: DocKind } | null>(null);
  const [ask, setAsk] = useState<DocKind | null>(null);
  const shownForm = useKept(form);
  const shownAsk = useKept(ask);
  const forms = useOpenings(!!form);
  const asks = useOpenings(!!ask);
  const id = d.vendor._id;
  return (
    <Section title="Documents" flush action={<Button variant="outline" onClick={() => setForm({ kind: d.missingDocs[0]?.kind ?? "autre" })}><PlusIcon data-icon="inline-start" />Ajouter</Button>}>
      <ul className="divide-y border-t">
        {d.docs.map((x) => {
          const name = x.label || VENDOR_DOC[x.kind];
          const state = x.state === "expire" ? `A expiré le ${shortDay(x.expiresOn!)}` : x.expiresOn ? `${x.state === "bientot" ? "Expire le" : "Valable jusqu'au"} ${shortDay(x.expiresOn)}` : "Reçu";
          return (
            <li key={x._id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 pr-3 pl-5">
              <span className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="font-medium">{name}</span>
                <span className={cn("text-xs", x.state === "expire" ? "font-medium text-tone-copper" : x.state === "bientot" ? "font-medium text-tone-amber" : "text-muted-foreground")}>{x.state === "ok" ? null : <TriangleAlertIcon aria-hidden className="mr-1 inline size-3.5 align-text-bottom" />}{state}</span>
                {x.file ? <span className="text-xs"><FileLink file={x.file} /></span> : <span className="text-xs text-muted-foreground">Fichier pas encore ajouté</span>}
              </span>
              <span className="flex items-center gap-1">
                {x.state === "ok" ? null : <Button variant="outline" onClick={() => setAsk(x.kind)}>{d.vendor.askedDocs?.some((a) => a.kind === x.kind) ? "Redemander" : "Demander"}</Button>}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions, ${name}`}><EllipsisIcon /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuGroup>
                      <DropdownMenuItem onSelect={() => setForm({ doc: x })}><PencilIcon />Mettre à jour</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => void remove.run({ id: x._id }, "Document retiré.")}><Trash2Icon />Retirer</DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </li>
          );
        })}
        {d.missingDocs.map((m) => (
          <li key={m.kind} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 pr-3 pl-5">
            <span className="flex min-w-0 flex-1 basis-40 flex-col"><span className="font-medium">{VENDOR_DOC[m.kind]}</span><span className="text-xs text-tone-amber">{m.askedAt ? `Demandé le ${shortDay(dayInParis(m.askedAt))}` : "Manquant"}</span></span>
            <span className="flex flex-wrap gap-1"><Button variant="ghost" onClick={() => setForm({ kind: m.kind })} aria-label={`Ajouter, ${VENDOR_DOC[m.kind]}`}>Ajouter</Button><Button variant="outline" onClick={() => setAsk(m.kind)} aria-label={`${m.askedAt ? "Redemander" : "Demander"}, ${VENDOR_DOC[m.kind]}`}>{m.askedAt ? "Redemander" : "Demander"}</Button></span>
          </li>
        ))}
      </ul>
      {shownForm ? <DocForm key={`f${forms}`} open={!!form} onClose={() => setForm(null)} vendorId={id} doc={shownForm.doc} kind={shownForm.kind} /> : null}
      {shownAsk ? <AskDocPanel key={`a${asks}`} open={!!ask} onClose={() => setAsk(null)} vendor={d.vendor} kind={shownAsk} /> : null}
    </Section>
  );
}
