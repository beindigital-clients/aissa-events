"use client";

/** Éditeur de devis, en page entière. Le brouillon s'enregistre tout seul dès que le client est connu. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useConvex, useQuery } from "convex/react";
import { CopyIcon, EllipsisIcon, FileXIcon, InfoIcon, SendIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { Draft } from "@convex/quotes";
import { ActionButton, Choice, Confirm, DayInput, EmptyState, Money, MoneyInput, Page, Pick, QtyInput, Rows, Section, TimeInput } from "@/components/kit";
import { Crumb } from "@/components/shell/crumb";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ClientPicker } from "@/features/clients/client-picker";
import { PdfButton } from "@/features/documents/download";
import { devisData } from "@/features/documents/types";
import { PortalPreview } from "@/features/portal/portal";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { linesTotal } from "@shared/catalog";
import { addDays, isDay, longDay } from "@shared/dates";
import { EVENT_TYPES } from "@shared/labels";
import { formatCents, rate, share, toHt } from "@shared/money";
import { checkQuote } from "@shared/quotes";
import { useAutosave } from "./autosave";
import { ContractSection, fresh, refill } from "./contract-section";
import { LinesSection, MarginBox, Sum, addItem, useGuests, useItems, useVendorCosts, type Items } from "./lines";
import { Bar, BottomTotal, Checks, SaveError, SaveStatus, Split, goTo, useAdmin } from "./parts";
import { DateNote, useAvailability } from "./schedule";

type Setup = NonNullable<ReturnType<typeof useQuery<typeof api.quotes.setup>>>;
interface Known { _id: Id<"quotes">; number: string; token: string; updatedAt: number; eventId?: Id<"events">; replaces: { _id: Id<"quotes">; number: string } | null }
interface Start { draft: Draft; known: Known | null; request?: { _id: Id<"requests">; name: string; wish?: string; details?: unknown } | null; prospect?: { name: string; email?: string } | null; kept?: boolean }

const KEPT = "aissa-hub.devis-nouveau";
const readKept = (): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Draft | null;
    return d && Array.isArray(d.lines) && Array.isArray(d.clauses) ? d : null;
  } catch {
    return null;
  }
};
const keep = (d: Draft | null): void => {
  try {
    if (d) localStorage.setItem(KEPT, JSON.stringify(d));
    else localStorage.removeItem(KEPT);
  } catch {
    // stockage du navigateur indisponible : la saisie reste à l'écran
  }
};

const values = (s: Setup, d: Pick<Draft, "balanceDays" | "cautionCents">) => ({ balanceDays: d.balanceDays, cautionCents: d.cautionCents, capacity: s.capacity, extraHourCents: s.extraHourCents });
const blank = (s: Setup, today: string): Draft => ({
  eventName: "", eventType: "", eventDate: "", guests: 0, venue: "espace", lines: [], discountCents: 0, vatMode: s.vatMode, depositPct: s.depositPct, balanceDays: s.balanceDays, cautionCents: s.cautionCents, validUntil: addDays(today, s.quoteValidityDays), clauses: fresh(s.clauses, values(s, s)),
});

// ------------------------------------------------------------------------------------------------ arrivée

/**
 * Après le premier enregistrement, l'adresse devient celle du brouillon sans que la page change. Cette page reconnaît donc « son »
 * brouillon, rouvre celui d'un retour en arrière du navigateur, et repart à neuf quand on demande un autre nouveau devis.
 */
export function NewQuotePage() {
  const path = usePathname();
  const here = `${path}?${useSearchParams()}`;
  const [at, setAt] = useState<{ here: string; n: number; mine: string | null }>({ here, n: 0, mine: null });
  const id = /^\/devis\/([^/]+)\/modifier$/.exec(path)?.[1];
  if (at.here !== here) setAt(id ? { ...at, here } : { here, n: at.n + 1, mine: null });
  return id && id !== at.mine ? <EditQuotePage key={id} id={id} /> : <Fresh key={at.n} onCreated={(mine) => setAt((x) => ({ ...x, mine }))} />;
}

function Fresh({ onCreated }: { onCreated: (id: string) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const [asked] = useState(() => ({ client: params.get("client") ?? undefined, demande: params.get("demande") ?? undefined, copie: params.get("copie") ?? undefined, item: params.get("prestation"), date: params.get("date") }));
  const today = useToday();
  const setup = useQuery(api.quotes.setup, {});
  const from = useQuery(api.quotes.prefill, { client: asked.client, demande: asked.demande, copie: asked.copie });
  const items = useItems();
  const [start, setStart] = useState<Start | null>(null);
  // le brouillon que cette page vient de créer n'est pas « un autre » brouillon
  const existing = start ? null : from?.existing;
  useEffect(() => {
    if (existing) router.replace(`/devis/${existing}/modifier`);
  }, [existing, router]);
  if (!start && setup && from && items && !existing) {
    const plain = !asked.client && !asked.demande && !asked.copie && !asked.item && !asked.date;
    const kept = plain ? readKept() : null;
    const base = { ...blank(setup, today), ...kept, ...from.draft };
    const item = asked.item ? items.get(asked.item) : undefined;
    setStart({
      draft: { ...base, ...(isDay(asked.date) ? { eventDate: asked.date } : {}), ...(kept && kept.validUntil < today ? { validUntil: addDays(today, setup.quoteValidityDays) } : {}), ...(item ? { lines: addItem(base.lines, item, base.guests) } : {}) },
      known: null, request: from.request, prospect: from.prospect, kept: !!kept,
    });
  }
  if (!start || !setup) return <Page><Crumb label="Nouveau devis" /><Rows n={8} className="p-0" /></Page>;
  return <Editor start={start} setup={setup} items={items} onCreated={onCreated} onReset={() => { keep(null); setStart({ draft: blank(setup, today), known: null }); }} missing={from?.missing} key={start.kept ? "repris" : "neuf"} />;
}

export function EditQuotePage({ id }: { id: string }) {
  const found = useQuery(api.quotes.editor, { id });
  const setup = useQuery(api.quotes.setup, {});
  const items = useItems();
  const [start, setStart] = useState<Start | null>(null);
  if (!start && found?.status === "brouillon") setStart({ draft: found.draft, known: found });
  if (found === undefined || !setup) return <Page><Rows n={8} className="p-0" /></Page>;
  if (!found) return <Page><Section><EmptyState icon={FileXIcon} title="Ce devis n'existe plus" text="Il a peut-être été supprimé." action={<Button asChild><Link href="/devis">Voir les devis</Link></Button>} /></Section></Page>;
  if (found.status !== "brouillon") return <Gone id={found._id} number={found.number} />;
  return start ? <Editor start={start} setup={setup} items={items} /> : null;
}
const Gone = ({ id, number }: { id: string; number: string }) => (
  <Page><Crumb label={`Devis ${number}`} /><Section><EmptyState icon={SendIcon} title={`Le devis ${number} est déjà parti`} text="Un devis envoyé ne se réécrit pas : vous pouvez en préparer une nouvelle version." action={<Button asChild><Link href={`/devis?fiche=${id}`}>Ouvrir le devis</Link></Button>} /></Section></Page>
);

// ------------------------------------------------------------------------------------------------ éditeur

function Editor({ start, setup, items, onReset, onCreated, missing }: { start: Start; setup: Setup; items: Items | undefined; onReset?: () => void; onCreated?: (id: string) => void; missing?: boolean }) {
  const router = useRouter();
  const convex = useConvex();
  const today = useToday();
  const admin = useAdmin();
  const [d, setD] = useState(start.draft);
  const [known, setKnown] = useState(start.known);
  const [view, setView] = useState<"composer" | "apercu">("composer");
  const [asking, setAsking] = useState<"envoyer" | "supprimer" | null>(null);
  const [going, setGoing] = useState(false);
  const base = useRef(start.known);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  const auto = useAutosave(d, {
    ready: !!d.clientId || !!start.request,
    save: async (draft) => {
      const b = base.current;
      const { value } = await convex.mutation(api.quotes.save, b ? { id: b._id, base: b.updatedAt, draft } : { requestId: start.request?._id, draft });
      base.current = { _id: value.id, number: value.number, updatedAt: value.updatedAt, token: b?.token ?? "", eventId: b?.eventId, replaces: b?.replaces ?? null };
      if (b) return;
      keep(null);
      setKnown(base.current);
      onCreated?.(value.id);
      // l'adresse suit sans recharger la page, pour ne pas perdre le curseur
      if (/^\/devis\/nouveau$/.test(window.location.pathname)) window.history.replaceState(null, "", `/devis/${value.id}/modifier`);
      if (!draft.clientId) setD((x) => ({ ...x, clientId: x.clientId ?? value.clientId }));
    },
  });
  const { state } = auto;
  useEffect(() => {
    if (state === "attente") keep(d);
  }, [state, d]);

  const live = useQuery(api.quotes.get, known ? { id: known._id } : "skip");
  const clients = useQuery(api.clients.choices, { keep: d.clientId });
  const client = clients?.find((c) => c._id === d.clientId) ?? null;
  const vat = { mode: d.vatMode, rateBp: setup.vatRateBp };
  const gross = linesTotal(d.lines);
  const total = Math.max(0, gross - d.discountCents);
  const deposit = share(total, d.depositPct);
  const free = useAvailability({ date: d.eventDate, startTime: d.startTime, endTime: d.endTime, venue: d.venue }, d.lines, known?.eventId);
  const costs = useVendorCosts(d.lines, items);
  const checks = checkQuote({ ...d, client: client ?? start.prospect ?? (d.clientId ? { name: "", email: "?" } : null) }, { today, capacity: setup.capacity, busy: free ? { confirmed: free.confirmed, options: free.options } : undefined, shortages: free?.shortages, items: items ?? new Map() });
  const blocking = checks.filter((c) => c.level === "bloque");
  const guests = useGuests(d.guests, d.lines, (n, lines) => setD((x) => ({ ...x, guests: n, lines: lines(x.lines) })));

  const send = useSave(api.quotes.send);
  const remove = useSave(api.quotes.remove);
  const go = (key: string) => {
    setView("composer");
    setTimeout(() => goTo(TARGET[key.split(":")[0]] ?? "devis-lignes"), 60);
  };
  /** Écrit le brouillon, et le crée s'il n'existe pas encore. */
  const settle = async (): Promise<Id<"quotes"> | null> => {
    setGoing(true);
    try {
      return (await auto.flush(!base.current)) ? (base.current?._id ?? null) : null;
    } finally {
      setGoing(false);
    }
  };
  const ask = async () => {
    if (blocking.length) {
      toast.error(`${blocking[0].title}.`, { description: blocking[0].detail });
      return go(blocking[0].key);
    }
    if (await settle()) setAsking("envoyer");
  };
  const sendNow = async () => {
    const id = await settle();
    if (!id) return;
    const way = await send.run({ id }, live?.mail === "email" ? `Devis envoyé à ${client?.name ?? "votre client"}.` : "Devis prêt. Il reste à transmettre le message au client.");
    if (way) router.push(`/devis?fiche=${id}`);
  };
  const drop = async () => {
    if (!known) return;
    auto.stop(true);
    if ((await remove.run({ id: known._id }, "Brouillon supprimé.")) === undefined) return auto.stop(false);
    router.push("/devis");
  };
  const show = async (v: typeof view) => {
    const lacking = v === "composer" ? null : !d.clientId && !start.request ? ["client", "Choisissez d'abord le client."] : !isDay(d.eventDate) ? ["date", "Indiquez d'abord la date de l'événement."] : !isDay(d.validUntil) ? ["validite", "Indiquez d'abord jusqu'à quand le devis est valable."] : null;
    if (lacking) {
      toast.error(lacking[1]);
      return go(lacking[0]);
    }
    if (v === "apercu" && !(await settle())) return;
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const conditions = (p: Partial<Pick<Draft, "balanceDays" | "cautionCents">>) => setD((x) => ({ ...x, ...p, clauses: refill(x.clauses, setup.clauses, values(setup, x), values(setup, { ...x, ...p })) }));
  // l'undo d'un envoi, ou un autre écran, peut changer l'état du devis pendant qu'on le regarde
  if (live && live.quote.status !== "brouillon" && !send.pending) return <Gone id={live.quote._id} number={live.quote.number} />;
  if (live === null) return <Page><Section><EmptyState icon={FileXIcon} title="Ce brouillon a été supprimé" action={<Button asChild><Link href="/devis">Voir les devis</Link></Button>} /></Section></Page>;

  const title = known ? `Devis ${known.number}` : "Nouveau devis";
  const badHours = !!d.startTime !== !!d.endTime;
  return (
    <>
      <Crumb label={title} />
      <h1 className="sr-only">{title}</h1>
      <Bar>
        <Choice label="Affichage" value={view} onChange={(v) => void show(v)} options={[{ value: "composer", label: "Composer" }, { value: "apercu", label: "Aperçu client" }]} />
        <SaveStatus state={state} idle={known ? "Enregistré" : "S'enregistre dès votre première modification"} />
        <div className="ml-auto flex items-center gap-2">
          {known ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions"><EllipsisIcon /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuItem className="min-h-10" onSelect={() => void settle().then((id) => id && router.push(`/devis?fiche=${id}`))}><InfoIcon />Ouvrir la fiche du devis</DropdownMenuItem>
                  <DropdownMenuItem className="min-h-10" onSelect={() => void settle().then((id) => id && router.push(`/devis/nouveau?copie=${id}`))}><CopyIcon />Dupliquer</DropdownMenuItem>
                  <DropdownMenuItem className="min-h-10" variant="destructive" onSelect={() => setAsking("supprimer")}><Trash2Icon />Supprimer le brouillon</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <ActionButton icon={SendIcon} pending={going || send.pending} onClick={() => void ask()}>{client && !client.email ? "Préparer l'envoi" : "Envoyer au client"}</ActionButton>
        </div>
      </Bar>
      {view === "apercu" && live ? (
        <ClientPreview token={live.quote.token}>
          <PdfButton kind="devis" data={devisData(live.quote, live.client)} />
        </ClientPreview>
      ) : (
        <>
          <Split
            aside={
              <>
                <div>
                  <p className="text-muted-foreground">{d.vatMode === "assujetti" ? "Total TTC" : "Total"}</p>
                  <p className="text-3xl font-semibold tracking-tight" data-testid="total"><Money cents={total} /></p>
                  <dl className="mt-4 flex flex-col divide-y border-t pt-2">
                    {d.discountCents ? <><Sum label="Prestations" cents={gross} /><Sum label="Remise" cents={-d.discountCents} /></> : null}
                    {d.vatMode === "assujetti" ? <><Sum label="Total HT" cents={toHt(total, vat)} /><Sum label={`TVA ${setup.vatRateBp / 100} %`.replace(".", ",")} cents={total - toHt(total, vat)} /></> : null}
                    <Sum label={`Acompte à la signature, ${d.depositPct} %`} cents={deposit} />
                    <Sum label={d.balanceDays ? `Solde, ${d.balanceDays} jour${d.balanceDays > 1 ? "s" : ""} avant` : "Solde, le jour même"} cents={total - deposit} />
                  </dl>
                </div>
                {admin && costs && d.lines.length ? <MarginBox costs={costs} totalCents={total} vat={vat} /> : null}
                <section aria-labelledby="devis-controles"><h2 id="devis-controles" className="mb-3 font-semibold">Vérifications</h2><Checks checks={checks} onGo={go} /></section>
                {costs?.vendors.length ? <section aria-labelledby="devis-achats"><h2 id="devis-achats" className="mb-1.5 font-semibold">À commander après signature</h2><p className="text-muted-foreground wrap-anywhere">{costs.vendors.map((v) => v.name).join(", ")}</p></section> : null}
              </>
            }
          >
            <SaveError error={auto.error} onRetry={() => void auto.flush()} />
            {missing ? <Alert variant="warning"><InfoIcon /><AlertTitle>La fiche demandée n&apos;existe plus</AlertTitle><AlertDescription>Vous pouvez quand même préparer ce devis.</AlertDescription></Alert> : null}
            {start.kept && !known ? <Alert variant="info" className="flex flex-wrap items-center gap-x-4 gap-y-3"><InfoIcon /><div className="min-w-0 flex-1 basis-64"><AlertTitle>Votre saisie a été retrouvée</AlertTitle><AlertDescription>Choisissez un client pour enregistrer ce devis.</AlertDescription></div><Button variant="outline" onClick={onReset}>Repartir de zéro</Button></Alert> : null}
            {known?.replaces ? <Alert variant="info"><InfoIcon /><AlertTitle>Nouvelle version du devis {known.replaces.number}</AlertTitle><AlertDescription>L&apos;ancien devis reste valable et peut être signé jusqu&apos;à l&apos;envoi de celui-ci. Le client garde le même lien.</AlertDescription></Alert> : null}
            {start.request ? <Alert><InfoIcon /><AlertTitle>Demande de {start.request.name}</AlertTitle><AlertDescription className="whitespace-pre-line">{start.request.wish || "Aucun souhait précisé."}</AlertDescription></Alert> : null}

            <Section title="Client et événement" className="@container">
              <div className="grid gap-5 @lg:grid-cols-2">
                <Field className="@lg:col-span-2">
                  <FieldLabel htmlFor="devis-client">Client</FieldLabel>
                  <ClientPicker id="devis-client" value={d.clientId} onChange={(clientId) => set({ clientId })} />
                  {start.prospect && !d.clientId ? <FieldDescription>{start.prospect.name} sera ajouté à vos clients dès l&apos;enregistrement du devis.</FieldDescription> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="devis-type">Type d&apos;événement</FieldLabel>
                  <Pick id="devis-type" value={d.eventType || undefined} onChange={(eventType: string) => set({ eventType, ...(d.eventName.trim() ? {} : { eventName: suggest(eventType, client) }) })} options={d.eventType && !(EVENT_TYPES as readonly string[]).includes(d.eventType) ? [d.eventType, ...EVENT_TYPES] : (EVENT_TYPES as readonly string[])} />
                </Field>
                <Field><FieldLabel htmlFor="devis-nom">Nom de l&apos;événement</FieldLabel><Input id="devis-nom" value={d.eventName} maxLength={120} onChange={(e) => set({ eventName: e.target.value })} placeholder="Anniversaire de Mariam" /></Field>
                <Field>
                  <FieldLabel htmlFor="devis-date">Date</FieldLabel>
                  <DayInput id="devis-date" day={d.eventDate} min={today} onDay={(eventDate) => set({ eventDate })} />
                  <DateNote when={{ date: d.eventDate, venue: d.venue }} today={today} free={free} />
                </Field>
                <Field data-invalid={badHours}>
                  <FieldLabel htmlFor="devis-heures">Horaires</FieldLabel>
                  <div className="flex items-center gap-2">
                    <TimeInput id="devis-heures" aria-label="Heure de début" time={d.startTime} aria-invalid={badHours && !d.startTime} onTime={(v) => set({ startTime: v || undefined })} />
                    <span aria-hidden className="text-muted-foreground">à</span>
                    <TimeInput aria-label="Heure de fin" time={d.endTime} aria-invalid={badHours && !d.endTime} onTime={(v) => set({ endTime: v || undefined })} />
                  </div>
                  {badHours ? <FieldError>Indiquez le début et la fin.</FieldError> : d.startTime && d.endTime && d.endTime < d.startTime ? <FieldDescription>Se termine le lendemain.</FieldDescription> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="devis-invites">Invités</FieldLabel>
                  <QtyInput id="devis-invites" inputMode="numeric" qty={d.guests || undefined} onFocus={guests.onFocus} onQty={guests.onQty} unit="personnes" />
                  {d.venue === "espace" && d.guests > setup.capacity ? <p role="status" className="text-tone-amber">L&apos;Espace Events accueille {setup.capacity} personnes au maximum.</p> : null}
                </Field>
                <Field>
                  <FieldLabel asChild><span>Lieu</span></FieldLabel>
                  <Choice label="Lieu" value={d.venue} onChange={(venue) => set({ venue })} options={[{ value: "espace", label: "Espace Events" }, { value: "exterieur", label: "Autre lieu" }]} />
                </Field>
                {d.venue === "exterieur" ? <Field className="@lg:col-span-2"><FieldLabel htmlFor="devis-lieu">Adresse du lieu</FieldLabel><Input id="devis-lieu" value={d.venueAddress ?? ""} maxLength={300} onChange={(e) => set({ venueAddress: e.target.value })} /></Field> : null}
              </div>
            </Section>

            <LinesSection packs lines={d.lines} guests={d.guests} items={items} onLines={(f) => setD((x) => ({ ...x, lines: f(x.lines) }))} />

            <Section title="Conditions" className="@container">
              <div className="grid gap-5 @lg:grid-cols-2 @3xl:grid-cols-3">
                <Field data-invalid={d.discountCents > gross && !!gross}>
                  <FieldLabel htmlFor="devis-remise">Remise</FieldLabel>
                  <MoneyInput id="devis-remise" cents={d.discountCents || undefined} onCents={(v) => set({ discountCents: v ?? 0 })} placeholder="0" />
                  {d.discountCents > gross && gross ? <FieldError>La remise dépasse le montant des prestations.</FieldError> : d.discountCents && gross ? <FieldDescription>Soit {rate(d.discountCents, gross)} % des prestations</FieldDescription> : null}
                </Field>
                <Field><FieldLabel htmlFor="devis-acompte">Acompte à la signature</FieldLabel><QtyInput id="devis-acompte" inputMode="numeric" qty={d.depositPct} onQty={(v) => set({ depositPct: Math.min(100, Math.round(v ?? 0)) })} unit="%" /></Field>
                <Field><FieldLabel htmlFor="devis-solde">Solde à régler</FieldLabel><QtyInput id="devis-solde" inputMode="numeric" qty={d.balanceDays} onQty={(v) => conditions({ balanceDays: Math.min(365, Math.round(v ?? 0)) })} unit="jours avant" /></Field>
                <Field><FieldLabel htmlFor="devis-caution">Caution</FieldLabel><MoneyInput id="devis-caution" cents={d.cautionCents} onCents={(v) => conditions({ cautionCents: v ?? 0 })} /></Field>
                <Field><FieldLabel htmlFor="devis-validite">Devis valable jusqu&apos;au</FieldLabel><DayInput id="devis-validite" day={d.validUntil} min={today} onDay={(validUntil) => set({ validUntil })} /></Field>
                <Field><FieldLabel asChild><span>TVA</span></FieldLabel><Choice label="TVA" value={d.vatMode} onChange={(vatMode) => set({ vatMode })} options={[{ value: "assujetti", label: `${setup.vatRateBp / 100} %`.replace(".", ",") }, { value: "franchise", label: "Sans TVA" }]} /></Field>
                <Field className="@lg:col-span-2 @3xl:col-span-3"><FieldLabel htmlFor="devis-message">Message au client, affiché en haut du devis</FieldLabel><Textarea id="devis-message" rows={3} maxLength={3000} value={d.message ?? ""} onChange={(e) => set({ message: e.target.value || undefined })} /></Field>
              </div>
            </Section>

            <ContractSection clauses={d.clauses} templates={setup.clauses} values={values(setup, d)} onClauses={(clauses) => set({ clauses })} />
          </Split>
          <BottomTotal label={d.vatMode === "assujetti" ? "Total TTC" : "Total"}><Money cents={total} /></BottomTotal>
        </>
      )}
      <Confirm
        open={asking === "envoyer"} onOpenChange={(o) => !o && setAsking(null)} title={`Envoyer ce devis de ${formatCents(total)} ?`}
        text={live?.mail === "email" ? `${client?.name} le recevra par e-mail à ${client?.email}, avec un lien pour le lire et le signer.` : live?.mail === "manuel" ? "L'envoi automatique n'est pas encore branché : le message sera prêt à copier, avec le lien du client." : `${client?.name ?? "Ce client"} n'a pas d'adresse e-mail : le lien sera prêt à copier.`}
        confirm={live?.mail === "email" ? "Envoyer le devis" : "Préparer le message"} onConfirm={() => void sendNow()}
      >
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>{isDay(d.eventDate) ? `Le ${longDay(d.eventDate)} passe en option dans votre calendrier.` : "La date passe en option dans votre calendrier."}</li>
          {known?.replaces ? <li>Cette version remplace le devis {known.replaces.number}, qui ne pourra plus être signé.</li> : null}
          <li>Une fois parti, ce devis ne se réécrit plus : vous préparerez une nouvelle version.</li>
          {checks.filter((c) => c.level === "attention").map((c) => <li key={c.key} className="text-tone-amber">{c.title}</li>)}
        </ul>
      </Confirm>
      <Confirm open={asking === "supprimer"} onOpenChange={(o) => !o && setAsking(null)} danger title="Supprimer ce brouillon ?" text={known?.replaces ? `Le devis ${known.replaces.number} reste valable.` : "Le client ne l'a jamais reçu."} confirm="Supprimer" onConfirm={() => void drop()} />
    </>
  );
}

const TARGET: Record<string, string> = { client: "devis-client", email: "devis-client", nom: "devis-nom", date: "devis-date", heures: "devis-heures", invites: "devis-invites", lieu: "devis-lieu", lignes: "devis-lignes", remise: "devis-remise", validite: "devis-validite" };
const suggest = (type: string, client: { name: string; kind: string; contactName?: string } | null): string => (!client ? "" : client.kind === "entreprise" ? `${type} ${client.name}` : `${type} de ${client.name.split(" ")[0]}`);

/** L'espace client tel qu'il sera, sur ordinateur ou sur téléphone. */
function ClientPreview({ token, children }: { token: string; children?: React.ReactNode }) {
  const [size, setSize] = useState<"ordinateur" | "telephone">("ordinateur");
  return (
    <div className="flex flex-1 flex-col gap-5 bg-muted px-4 py-6 sm:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3">
        <Choice label="Taille de l'écran" value={size} onChange={setSize} options={[{ value: "ordinateur", label: "Ordinateur" }, { value: "telephone", label: "Téléphone" }]} className="max-sm:hidden" />
        {children}
      </div>
      <PortalPreview token={token} className={cn("mx-auto w-full rounded-xl shadow-lg ring-1 ring-border", size === "telephone" ? "max-w-[24.5rem]" : "max-w-5xl")} />
    </div>
  );
}
