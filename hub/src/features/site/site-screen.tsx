"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, ChevronRightIcon, CloudOffIcon, ExternalLinkIcon, GlobeIcon, HistoryIcon, PencilIcon, PlusIcon, SearchXIcon, Undo2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { collectionOf, fullPath, pageOf, PAGES, type Collection, type Section as Part, type SitePage } from "@convex/model/siteFields";
import { docName, getPath, type SiteDoc } from "@convex/model/siteModel";
import { ActionButton, CopyButton, EmptyState, matches, Page, PageHeader, Rows, SearchField, Section } from "@/components/kit";
import { Crumb } from "@/components/shell/crumb";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAddress } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { dayInParis, longDay, monthName } from "@shared/dates";
import { countFor, isLocked, listed, publicUrl, SiteProvider, SitePhoto, useSite, valueAt, type Photo } from "./data";
import { DocForm } from "./doc-form";
import { HistoryPanel, PublishBar, ReviewPanel } from "./publish";
import { isEmpty, Value } from "./values";

// ------------------------------------------------------------------------------------------------ cadre

export function SiteShell({ children }: { children: ReactNode }) {
  return <SiteProvider><Suspense fallback={<Page><Rows /></Page>}><Frame>{children}</Frame></Suspense></SiteProvider>;
}
function Frame({ children }: { children: ReactNode }) {
  const { state, reload, reloading } = useSite();
  const at = useAddress();
  const view = at.get("vue");
  if (state.state === "attente") return <Page><PageHeader title="Mon site" /><Section flush><Rows n={7} /></Section></Page>;
  if (state.state === "absent") return <NotLinked missing={state.missing} />;
  if (state.state === "erreur")
    return <Page><PageHeader title="Mon site" /><Section><EmptyState icon={CloudOffIcon} title="Le contenu du site n'a pas pu être lu" text={state.message} action={<ActionButton pending={reloading} onClick={() => void reload()}>Réessayer</ActionButton>} /></Section></Page>;
  const close = () => at.set({ vue: null }, "replace");
  return (
    <>
      <div className="@container">
        <div className="mx-auto grid w-full max-w-7xl @3xl:min-h-[calc(100svh-4rem)] @3xl:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="hidden border-r py-8 pr-4 pl-4 @3xl:block"><div className="sticky top-20 max-h-[calc(100svh-6rem)] overflow-y-auto"><PageList /></div></aside>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
      {view === "modifications" ? <ReviewPanel onClose={close} /> : view === "historique" ? <HistoryPanel onClose={close} /> : null}
    </>
  );
}

const STEPS: Record<string, string> = { SANITY_PROJECT_ID: "l'identifiant du projet Sanity du site", SANITY_WRITE_TOKEN: "un jeton Sanity avec le droit « Editor »" };
function NotLinked({ missing }: { missing: string[] }) {
  const text = [
    "Bonjour, pour modifier le site Aïssa Events depuis le hub, il faut ajouter ces réglages dans le tableau de bord Convex du hub (Settings, Environment Variables) :",
    ...missing.map((m) => `- ${m} : ${STEPS[m] ?? m}`),
    "- SANITY_DATASET : production",
    "- SITE_URL : l'adresse publique du site, avec https://",
    "- SITE_REVALIDATE_SECRET : la même valeur que SANITY_REVALIDATE_SECRET sur le site",
    "Le jeton se crée sur sanity.io/manage, dans API puis Tokens.",
  ].join("\n");
  return (
    <Page>
      <PageHeader title="Mon site" />
      <Section>
        <EmptyState icon={GlobeIcon} title="Votre site n'est pas encore relié au hub" text="Votre site fonctionne normalement. Pour le modifier d'ici, la personne qui s'en occupe doit donner une autorisation au hub, une seule fois. Copiez la marche à suivre et envoyez-la-lui." action={<CopyButton variant="default" text={text} label="Copier la marche à suivre" done="Copié. Collez-la dans un message." />} />
      </Section>
    </Page>
  );
}

// ------------------------------------------------------------------------------------------------ liste des pages

const GROUPS: SitePage["group"][] = ["Pages", "Contenus", "Réglages"];
function PageList({ roomy }: { roomy?: boolean }) {
  const { drafts } = useSite();
  const { page } = useParams<{ page?: string }>();
  const path = usePathname();
  const current = page ?? (roomy ? "" : "accueil");
  return (
    <nav aria-label="Pages du site" className="flex flex-col gap-5">
      {GROUPS.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          <h2 className="px-3 text-xs font-medium text-muted-foreground">{g}</h2>
          <ul className={cn(roomy && "divide-y overflow-hidden rounded-xl bg-card ring-1 ring-border")}>
            {PAGES.filter((p) => p.group === g).map((p) => {
              const n = countFor(drafts, p);
              return (
                <li key={p.slug}>
                  <Link href={`/site/${p.slug}`} aria-current={current === p.slug ? "page" : undefined} className={cn("flex min-h-10 items-center gap-3 rounded-md px-3 py-2 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset", roomy && "rounded-none px-4 py-3", current === p.slug && "bg-accent font-medium text-accent-foreground hover:bg-accent")}>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block", roomy && "font-medium")}>{p.name}</span>
                      {roomy ? <span className="block text-muted-foreground">{p.summary}</span> : null}
                    </span>
                    {n ? <Badge variant="accent" aria-label={`${n} à mettre en ligne`}>{n}</Badge> : null}
                    {roomy ? <ChevronRightIcon className="size-4 text-muted-foreground" /> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <Button variant="ghost" className="justify-start px-3 text-muted-foreground" asChild><Link href={`${path}?vue=historique`} scroll={false}><HistoryIcon data-icon="inline-start" />Historique</Link></Button>
    </nav>
  );
}

/** `/site` : la liste seule sur un téléphone, la liste et l'accueil sur un grand écran. */
export function SiteHome() {
  return (
    <>
      <Page className="@3xl:hidden"><PageHeader title="Mon site" description="Choisissez ce que vous voulez modifier." /><PublishBar /><PageList roomy /></Page>
      <div className="hidden @3xl:block"><PageView page={PAGES[0]} /></div>
    </>
  );
}
export function SitePageScreen({ slug }: { slug: string }) {
  const page = pageOf(slug);
  if (!page) return <Page><EmptyState icon={SearchXIcon} title="Cette page n'existe pas" action={<Button asChild><Link href="/site">Voir toutes les pages</Link></Button>} /></Page>;
  return <><Crumb label={page.name} /><PageView key={slug} page={page} /></>;
}

// ------------------------------------------------------------------------------------------------ une page

function PageView({ page }: { page: SitePage }) {
  const site = useSite();
  const at = useAddress();
  const part = page.sections.find((s) => s.key === at.get("partie"));
  const fiche = at.get("fiche");
  const doc = fiche ? site.next.get(fiche) : undefined;
  const c = page.collection;
  const close = () => at.set({ partie: null, fiche: null, nouveau: null }, "replace");
  const url = site.url ? `${site.url}${page.url}` : null;
  return (
    <Page className="gap-5">
      <Button variant="ghost" asChild className="-mb-2 -ml-3 self-start @3xl:hidden"><Link href="/site"><ArrowLeftIcon data-icon="inline-start" />Toutes les pages</Link></Button>
      <PageHeader
        title={page.name} description={page.summary}
        actions={<>{url ? <Button variant="outline" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" />Voir sur le site</a></Button> : null}{c ? <Button onClick={() => at.set({ nouveau: "1" })}><PlusIcon data-icon="inline-start" />{c.add}</Button> : null}</>}
      />
      <PublishBar />
      {c ? <Entries c={c} onOpen={(id) => at.set({ fiche: id })} /> : null}
      {c && page.sections.length ? <h2 className="mt-4 font-serif text-xl">Le reste de la page</h2> : null}
      {page.sections.map((s) => <PartCard key={s.key} page={page} part={s} onEdit={() => at.set({ partie: s.key })} />)}
      {part && page.doc ? <DocForm key={part.key} docType={page.doc} docId={page.doc} sections={[part]} title={part.title} onClose={close} /> : null}
      {c && at.get("nouveau") === "1" ? <DocForm key="nouveau" docType={c.type} docId={null} sections={c.sections} title={c.add} onClose={close} /> : null}
      {c && fiche && doc?._type === c.type && !isLocked(fiche) ? <DocForm key={fiche} docType={c.type} docId={fiche} sections={c.sections} title={docName(doc)} onClose={close} /> : null}
    </Page>
  );
}

/** Une partie de page : ce que le site affiche, et un seul bouton pour la modifier. */
function PartCard({ page, part, onEdit }: { page: SitePage; part: Part; onEdit: () => void }) {
  const { next, drafts } = useSite();
  const type = page.doc!;
  const doc = next.get(type);
  const hidden = part.toggle && getPath(doc, `${part.base}.enabled`) === false;
  const changed = drafts.some((d) => d.docId === type && (d.path === `${part.base}.enabled` || part.fields.some((f) => fullPath(part, f) === d.path)));
  const rows = part.fields.map((f) => ({ f, value: valueAt(doc, type, fullPath(part, f)) })).filter((r) => !isEmpty(r.value));
  const photo = rows.find((r) => r.f.kind === "photo");
  const text = rows.filter((r) => r !== photo);
  const shown = text.slice(0, 6);
  const rest = text.length - shown.length;
  return (
    <Section
      title={<span className="flex flex-wrap items-center gap-2">{part.title}{hidden ? <Badge variant="neutral">Masqué</Badge> : null}{changed ? <Badge variant="accent">À mettre en ligne</Badge> : null}</span>}
      action={<Button variant="outline" onClick={onEdit} aria-label={`Modifier : ${part.title}`}><PencilIcon data-icon="inline-start" />Modifier</Button>}
    >
      <div className={cn("flex flex-col gap-5 sm:flex-row", hidden && "opacity-60")}>
        {photo ? <SitePhoto photo={photo.value as Photo} className="w-40 shrink-0 self-start" /> : null}
        {rows.length ? (
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <dl className="flex flex-col gap-3">
              {shown.map(({ f, value }) => <div key={f.path}><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="wrap-break-word"><Value field={f} value={value} brief /></dd></div>)}
            </dl>
            {rest > 0 ? <p className="text-muted-foreground">et {rest} {rest > 1 ? "autres éléments" : "autre élément"}</p> : null}
          </div>
        ) : <p className="text-muted-foreground">Rien n&apos;est écrit ici pour le moment.</p>}
      </div>
      {part.more ? <Button variant="link" asChild className="mt-3 h-10 px-0"><Link href={`/site/${part.more.page}`}>{part.more.label}<ChevronRightIcon data-icon="inline-end" /></Link></Button> : null}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------------ fiches

function Entries({ c, onOpen }: { c: Collection; onOpen: (id: string) => void }) {
  const { next, live, drafts } = useSite();
  const [term, setTerm] = useState("");
  // une fiche en attente de retrait reste visible, pour pouvoir la garder
  const going = drafts.filter((d) => d.docType === c.type && d.path === "" && d.after === "null");
  const all = listed(new Map([...next, ...going.flatMap((d) => (live.has(d.docId) ? [[d.docId, live.get(d.docId)!] as const] : []))]), c.type);
  const found = all.filter((d) => matches(term, docName(d), String(d.quote ?? ""), String(d.authorRole ?? ""), String(d.tagline ?? "")));
  const field = c.sections.flatMap((s) => s.fields).find((f) => f.path === c.group);
  const mine = found.filter((d) => !isLocked(d._id));
  const groups: { title?: string; items: SiteDoc[]; note?: string }[] = field
    ? [...field.options!.map((o) => ({ title: o.label, items: mine.filter((d) => [d[c.group!]].flat()[0] === o.value) })), { title: "À classer", items: mine.filter((d) => !field.options!.some((o) => [d[c.group!]].flat()[0] === o.value)) }]
    : [{ items: mine }];
  const google = found.filter((d) => isLocked(d._id));
  if (google.length) groups.push({ title: "Avis repris de Google", items: google, note: "Ils se mettent à jour tout seuls et ne se modifient pas ici." });
  if (!all.length) return <Section><EmptyState icon={PlusIcon} title={`Aucun élément dans vos ${c.many}`} text="Utilisez le bouton en haut pour ajouter le premier." /></Section>;
  return (
    <>
      {all.length > 8 ? <SearchField value={term} onChange={setTerm} placeholder={`Chercher dans vos ${c.many}`} /> : null}
      {!found.length ? <Section><EmptyState icon={SearchXIcon} title="Rien ne correspond" action={<Button variant="outline" onClick={() => setTerm("")}>Tout afficher</Button>} /></Section> : null}
      {groups.filter((g) => g.items.length).map((g) => (
        <Section key={g.title ?? ""} flush title={g.title} description={g.note}>
          <ul className={cn("divide-y", g.title && "border-t")}>{g.items.map((d, i) => <Entry key={d._id} c={c} doc={d} group={g.items} i={i} sortable={c.sort === "order" && !term && !g.note} onOpen={onOpen} />)}</ul>
        </Section>
      ))}
    </>
  );
}

const line = (c: Collection, d: SiteDoc): string => {
  if (c.type === "testimonial") return String(d.quote ?? "");
  if (c.type === "post") return d.publishedAt ? longDay(dayInParis(Date.parse(String(d.publishedAt)))) : "";
  if (c.type === "realisation") return [d.typeLabel, d.location, d.eventDate ? monthName(String(d.eventDate).slice(0, 7)) : ""].filter(Boolean).join(", ");
  if (c.type === "pack") return [d.priceFrom ? `Dès ${String(d.priceFrom).replace(/\B(?=(\d{3})+$)/g, "\u202f")}\u00a0€` : d.priceLabel, d.tagline].filter(Boolean).join(", ");
  return String(d.priceLabel ?? "");
};

function Entry({ c, doc, group, i, sortable, onOpen }: { c: Collection; doc: SiteDoc; group: SiteDoc[]; i: number; sortable: boolean; onOpen: (id: string) => void }) {
  const site = useSite();
  const reorder = useSave(api.site.reorder);
  const drop = useSave(api.site.drop);
  const mine = site.drafts.filter((d) => d.docId === doc._id);
  const whole = mine.find((d) => d.path === "");
  const going = whole?.after === "null";
  const locked = isLocked(doc._id);
  const name = docName(doc);
  const second = line(c, doc);
  const photo = (doc.cover ?? doc.authorImage) as Photo | undefined;
  const url = site.live.has(doc._id) && collectionOf(c.type)?.url ? publicUrl(site, c.type, doc._id) : null;
  const neighbour = (j: number) => !!group[j] && (!c.starred || (group[j].featured === true) === (doc.featured === true));
  const move = (j: number) => {
    const order = group.map((d) => d);
    [order[i], order[j]] = [order[j], order[i]];
    const items = order.flatMap((d, n) => {
      if (d.order === n + 1) return [];
      const draft = site.drafts.find((x) => x.docId === d._id && x.path === "order");
      const before = draft ? (JSON.parse(draft.before) as number | null) : getPath(site.live.get(d._id), "order");
      return [{ docId: d._id, docLabel: docName(d), before: typeof before === "number" ? before : null, after: n + 1 }];
    });
    void reorder.run({ docType: c.type, items }, "Nouvel ordre prêt. Il n'est pas encore en ligne.");
  };
  const body = (
    <>
      {photo?.asset ? <SitePhoto photo={photo} width={200} decorative className="max-h-16 w-14 shrink-0" /> : null}
      <span className="min-w-0 flex-1">
        <span className={cn("block font-medium wrap-break-word", going && "text-muted-foreground line-through")}>{name}</span>
        {second ? <span className="line-clamp-1 text-muted-foreground">{second}</span> : null}
      </span>
    </>
  );
  const badge = going ? <Badge variant="danger">Sera retiré</Badge> : whole ? <Badge variant="success">Nouveau</Badge> : mine.some((d) => d.path !== "order") ? <Badge variant="accent">À mettre en ligne</Badge> : null;
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 pr-3 pl-5">
      {locked || going ? <div className="flex min-h-12 min-w-48 flex-1 items-center gap-4 py-2">{body}{badge}</div> : (
        <button type="button" onClick={() => onOpen(doc._id)} aria-label={`Modifier : ${name}`} className="-ml-2 flex min-h-12 min-w-48 flex-1 items-center gap-4 rounded-md px-2 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">{body}{badge}</button>
      )}
      <div className="ml-auto flex items-center">
        {going ? <ActionButton variant="outline" icon={Undo2Icon} pending={drop.pending} onClick={() => void drop.run({ ids: [whole!._id] }, "C'est gardé.")}>Garder</ActionButton> : null}
        {url && !going ? <Button variant="ghost" size="icon" asChild><a href={url} target="_blank" rel="noreferrer" aria-label={`Voir sur le site : ${name}`} title="Voir sur le site"><ExternalLinkIcon /></a></Button> : null}
        {sortable && group.length > 1 && !going ? (
          <>
            <Button variant="ghost" size="icon" aria-label={`Monter : ${name}`} title="Monter" disabled={reorder.pending || !neighbour(i - 1)} onClick={() => move(i - 1)}><ArrowUpIcon /></Button>
            <Button variant="ghost" size="icon" aria-label={`Descendre : ${name}`} title="Descendre" disabled={reorder.pending || !neighbour(i + 1)} onClick={() => move(i + 1)}><ArrowDownIcon /></Button>
          </>
        ) : null}
      </div>
    </li>
  );
}
