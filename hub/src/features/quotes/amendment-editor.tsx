"use client";

/** Modification d'un devis signé. Rien ne bouge dans le dossier tant que le client n'a pas accepté. */
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { BellIcon, EllipsisIcon, FileXIcon, InfoIcon, PencilIcon, PenLineIcon, SendIcon, Trash2Icon, UndoIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ActionButton, Confirm, CopyButton, DayInput, EmptyState, Facts, Money, MoneyInput, Page, PageHeader, QtyInput, Rows, Section, StatusBadge, TimeInput } from "@/components/kit";
import { Crumb } from "@/components/shell/crumb";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { PdfButton } from "@/features/documents/download";
import { avenantData } from "@/features/documents/types";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { linesTotal } from "@shared/catalog";
import { capital, isDay, longDay, momentLabel } from "@shared/dates";
import { AMENDMENT_STATUS } from "@shared/labels";
import { formatCents } from "@shared/money";
import { amendmentChanges, checkQuote, followGuests } from "@shared/quotes";
import { useAutosave } from "./autosave";
import { LinesSection, MarginBox, Sum, useGuests, useItems, useVendorCosts, type VendorCosts } from "./lines";
import { Bar, BottomTotal, Checks, PaperForm, SaveError, SaveStatus, Split, Unsent, goTo, useAdmin } from "./parts";
import { DateNote, useAvailability } from "./schedule";

type Data = NonNullable<FunctionReturnType<typeof api.amendments.editor>>;
type Terms = Data["current"];
type Changes = ReturnType<typeof amendmentChanges>;
const CHANGE = { ajoute: { label: "Ajouté", tone: "success" }, modifie: { label: "Modifié", tone: "info" }, retire: { label: "Retiré", tone: "danger" } } as const;

export function AmendmentPage({ id }: { id: string }) {
  const d = useQuery(api.amendments.editor, { id });
  const setup = useQuery(api.quotes.setup, {});
  if (d === undefined || !setup) return <Page><Rows n={8} className="p-0" /></Page>;
  const back = (title: string, text: string) => <Page><Section><EmptyState icon={FileXIcon} title={title} text={text} action={<Button asChild><Link href={d ? `/evenements/${d.event._id}` : "/devis"}>{d ? "Ouvrir le dossier" : "Voir les devis"}</Link></Button>} /></Section></Page>;
  if (!d) return back("Cette modification n'existe pas", "Seul un devis signé peut recevoir une modification.");
  if (d.event.status === "annule" || d.quote.status !== "signe") return back("Ce devis ne se modifie plus", d.event.status === "annule" ? "L'événement est annulé." : "Le devis n'est pas encore signé : préparez plutôt une nouvelle version.");
  if (d.sent) return <Waiting d={d} sent={d.sent} />;
  if (d.event.status !== "confirme") return back("Ce devis ne se modifie plus", "L'événement est terminé.");
  // une nouvelle proposition repart du dossier du moment
  return <Editor key={`${d.past.length}`} d={d} setup={setup} />;
}

// ------------------------------------------------------------------------------------------------ en attente d'accord

function Waiting({ d, sent }: { d: Data; sent: NonNullable<Data["sent"]> }) {
  const router = useRouter();
  const [paper, setPaper] = useState(false);
  const [asking, setAsking] = useState(false);
  const sign = useSave(api.amendments.signPaper);
  const cancel = useSave(api.amendments.cancel);
  const remind = useSave(api.amendments.remind);
  const live = useQuery(api.quotes.get, { id: d.quote._id });
  const name = d.client?.name ?? "le client";
  return (
    <Page className="max-w-4xl">
      <Crumb label={`Modification, ${d.event.name}`} />
      <PageHeader title={`Modification ${sent.number}`} badge={<StatusBadge {...AMENDMENT_STATUS.envoye} />} description={`${d.event.name}. Le devis signé reste valable jusqu'à l'accord du client.`} actions={<PdfButton kind="avenant" data={avenantData(sent, d.quote, d.client, sent.changes)} />} />
      <Unsent message={live?.unsent ?? null} link={d.link} client={d.client} mail={d.mail} waiting what="la modification à accepter" />
      <Section title="Ce qui change" flush><ChangeList changes={sent.changes} /><div className="border-t bg-muted/50 px-5 py-4"><Totals before={sent.before.totalCents} after={sent.after.totalCents} /></div></Section>
      <Section title={`Accord de ${name}`}>
        <p className="text-muted-foreground">{sent.sentAt ? `Envoyée ${momentLabel(sent.sentAt).toLowerCase()}. ` : ""}Le client accepte ou refuse depuis son espace.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {d.mail === "sans_adresse" ? <CopyButton variant="default" text={d.link} label="Copier le lien du client" done="Lien copié." /> : <ActionButton icon={BellIcon} pending={remind.pending} onClick={() => void remind.run({ id: sent._id }, d.mail === "email" ? "Relance envoyée." : "Relance prête à copier, en haut de cette page.")}>Relancer</ActionButton>}
          <Button variant="outline" onClick={() => setPaper(true)}><PenLineIcon data-icon="inline-start" />Le client a donné son accord</Button>
          <ActionButton variant="outline" icon={PencilIcon} pending={cancel.pending} onClick={() => void cancel.run({ id: sent._id, redo: true }, "Modification reprise : le client ne peut plus accepter l'ancienne.")}>Corriger</ActionButton>
          <Button variant="ghost" onClick={() => setAsking(true)}><UndoIcon data-icon="inline-start" />Retirer la modification</Button>
        </div>
      </Section>
      <Past d={d} />
      <PaperForm key={String(paper)} open={paper} onClose={() => setPaper(false)} client={d.client} title="Accord du client" text="Le solde et les commandes s'ajustent dès l'enregistrement." submit="Enregistrer l'accord" onSign={async (a) => {
        const ok = (await sign.run({ id: sent._id, ...a }, "Modification acceptée : solde et commandes ajustés.")) !== undefined;
        if (ok) router.push(`/evenements/${d.event._id}`);
        return ok;
      }} />
      <Confirm open={asking} onOpenChange={setAsking} title="Retirer cette modification ?" text="Le client ne pourra plus l'accepter. Le devis signé ne change pas." confirm="Retirer" onConfirm={() => void cancel.run({ id: sent._id }, "Modification retirée.")} />
    </Page>
  );
}

const ChangeList = ({ changes, compact }: { changes: Changes; compact?: boolean }) => (
  <ul className="divide-y">
    {changes.rows.map((r, n) => (
      <li key={`${r.kind}${n}`} className={compact ? "py-2.5 first:pt-0 last:pb-0" : "px-5 py-3.5"}>
        <div className="flex items-baseline justify-between gap-4"><span className="min-w-0 font-medium wrap-anywhere">{r.name || "Ligne sans nom"}</span><Money cents={r.diffCents} sign /></div>
        <p className="text-muted-foreground">{CHANGE[r.kind].label}, {r.detail}</p>
      </li>
    ))}
    {changes.other.map((o) => <li key={o.label} className={compact ? "py-2.5 first:pt-0 last:pb-0" : "px-5 py-3.5"}><p className="font-medium">{o.label}</p><p className="text-muted-foreground">{capital(o.before)} devient {o.after}</p></li>)}
  </ul>
);
const Totals = ({ before, after, children }: { before: number; after: number; children?: ReactNode }) => (
  <dl className="flex flex-col divide-y"><Sum label="Total signé" cents={before} /><Sum label="Différence" cents={after - before} sign strong />{children ?? <Sum label="Nouveau total TTC" cents={after} strong />}</dl>
);

const Past = ({ d }: { d: Data }) =>
  d.past.length ? (
    <Section title="Modifications précédentes" flush>
      <ul className="divide-y border-t">
        {d.past.map((m) => (
          <li key={m._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <span className="min-w-0 flex-1 basis-48"><span className="block font-medium">{m.number}</span><span className="text-muted-foreground">{capital(momentLabel(m.decidedAt ?? m.createdAt))}</span></span>
            <StatusBadge {...AMENDMENT_STATUS[m.status]} />
            <Money cents={m.diffCents} sign className="min-w-20 text-right" />
            <PdfButton kind="avenant" variant="ghost" data={avenantData(m, d.quote, d.client, m.changes)}>PDF</PdfButton>
          </li>
        ))}
      </ul>
    </Section>
  ) : null;

// ------------------------------------------------------------------------------------------------ préparation

function Editor({ d, setup }: { d: Data; setup: FunctionReturnType<typeof api.quotes.setup> }) {
  const router = useRouter();
  const convex = useConvex();
  const today = useToday();
  const admin = useAdmin();
  const asked = Number(useSearchParams().get("invites")) || null;
  const items = useItems();
  const now = d.current;
  const [form, setForm] = useState<{ after: Terms; note: string }>(() => {
    const from = d.draft ?? null;
    const after = !from && asked && asked > 0 && asked <= 5000 ? { ...now, guests: asked, lines: followGuests(now.lines, now.guests, asked) } : d.start;
    return { after, note: from?.note ?? "" };
  });
  const [window_, setWindow] = useState<"envoyer" | "papier" | "abandonner" | null>(null);
  const [id, setId] = useState<Id<"amendments"> | null>(d.draft?._id ?? null);
  const [going, setGoing] = useState(false);
  const { after, note } = form;
  const set = (p: Partial<Terms>) => setForm((f) => ({ ...f, after: { ...f.after, ...p } }));

  const auto = useAutosave(form, { ready: true, save: async (f) => setId((await convex.mutation(api.amendments.save, { quoteId: d.quote._id, after: { ...f.after, totalCents: 0 }, note: f.note || undefined })).value) });
  const send = useSave(api.amendments.send);
  const sign = useSave(api.amendments.signPaper);
  const remove = useSave(api.amendments.remove);

  const total = Math.max(0, linesTotal(after.lines) - after.discountCents);
  const diff = total - now.totalCents;
  const changes = useMemo(() => amendmentChanges({ before: now, after }), [now, after]);
  const same = !changes.rows.length && !changes.other.length;
  const vat = { mode: d.quote.vatMode, rateBp: d.quote.vatRateBp };
  const free = useAvailability({ date: after.date, startTime: after.startTime, endTime: after.endTime, venue: d.event.venue }, after.lines, d.event._id);
  const costs = useVendorCosts(after.lines, items);
  const before = useVendorCosts(now.lines, items);
  const checks = checkQuote({ client: d.client, eventName: d.event.name, eventDate: after.date, startTime: after.startTime, endTime: after.endTime, guests: after.guests, venue: d.event.venue, venueAddress: d.quote.venueAddress ?? "connue", lines: after.lines, discountCents: after.discountCents }, { today, capacity: setup.capacity, busy: free, shortages: free?.shortages, items: items ?? new Map() });
  const blocking = checks.find((c) => c.level === "bloque");
  const guests = useGuests(after.guests, after.lines, (n, lines) => setForm((f) => ({ ...f, after: { ...f.after, guests: n, lines: lines(f.after.lines) } })));
  const orders = useMemo(() => (costs && before ? orderChanges(before, costs) : []), [before, costs]);
  const go = (key: string) => goTo(TARGET[key.split(":")[0]] ?? "devis-lignes");

  const open = async (w: "envoyer" | "papier") => {
    if (same) return void toast.error("Rien ne change pour le moment.", { description: "Modifiez une quantité, une prestation ou la date." });
    if (blocking) {
      toast.error(`${blocking.title}.`, { description: blocking.detail });
      return go(blocking.key);
    }
    setGoing(true);
    const ok = await auto.flush(!id);
    setGoing(false);
    if (ok) setWindow(w);
  };
  const leave = async () => {
    auto.stop(true);
    if (id && (await remove.run({ id }, "Modification abandonnée.")) === undefined) return auto.stop(false);
    router.push(`/evenements/${d.event._id}`);
  };
  const badHours = !after.startTime !== !after.endTime;
  const effect = d.balance !== null ? (d.balance + diff >= 0 ? null : `Le solde tombe à zéro, et un avoir de ${formatCents(-(d.balance + diff))} est émis à l'accord.`) : diff > 0 ? `Le solde est déjà facturé : une facture complémentaire de ${formatCents(diff)} sera émise à l'accord.` : diff < 0 ? `Le solde est déjà facturé : un avoir de ${formatCents(-diff)} sera émis à l'accord.` : null;
  const way = d.mail === "email";
  return (
    <>
      <Crumb label={`Modification, ${d.event.name}`} />
      <Bar>
        <div className="min-w-0 flex-1 basis-60"><h1 className="font-medium">Modification du devis {d.quote.number}</h1><SaveStatus state={auto.state} idle="Le devis signé reste valable jusqu'à l'accord du client." /></div>
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions"><EllipsisIcon /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuItem className="min-h-10" onSelect={() => void open("papier")}><PenLineIcon />Le client a donné son accord</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" variant="destructive" onSelect={() => (id || auto.dirty ? setWindow("abandonner") : void leave())}><Trash2Icon />Abandonner la modification</DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <ActionButton icon={SendIcon} pending={going || send.pending} onClick={() => void open("envoyer")}>Envoyer la modification</ActionButton>
        </div>
      </Bar>
      <Split
        aside={
          <>
            <div>
              <p className="text-muted-foreground">Nouveau total TTC</p>
              <p className="text-3xl font-semibold tracking-tight" data-testid="total"><Money cents={total} /></p>
              <div className="mt-4 border-t pt-2"><Totals before={now.totalCents} after={total}>{d.balance !== null ? <Sum label="Nouveau solde" cents={Math.max(0, d.balance + diff)} /> : <></>}</Totals></div>
              {effect ? <p className="mt-2 text-tone-amber">{effect}</p> : null}
            </div>
            <section aria-labelledby="modif-change"><h2 id="modif-change" className="mb-3 font-semibold">Ce qui change</h2>{same ? <p className="text-muted-foreground">Rien pour le moment.</p> : <ChangeList compact changes={changes} />}</section>
            {orders.length ? <section aria-labelledby="modif-achats"><h2 id="modif-achats" className="mb-2 font-semibold">À ajuster après accord</h2><Facts items={orders.map((o) => ({ label: o.name, value: admin ? <Money cents={o.cents} sign /> : o.cents > 0 ? "En hausse" : "En baisse" }))} /></section> : null}
            {admin && costs ? <MarginBox costs={costs} totalCents={total} vat={vat} /> : null}
            <section aria-labelledby="modif-controles"><h2 id="modif-controles" className="mb-3 font-semibold">Vérifications</h2><Checks checks={checks} onGo={go} /></section>
          </>
        }
      >
        <SaveError error={auto.error} onRetry={() => void auto.flush(true)} />
        {d.asked && after.guests === d.asked ? <Alert variant="info"><InfoIcon /><AlertTitle>{d.client?.name ?? "Le client"} annonce {d.asked} invités</AlertTitle><AlertDescription>Le nombre et les prestations par personne sont déjà mis à jour ci-dessous.</AlertDescription></Alert> : null}
        <Section title={d.event.name} className="@container">
          <div className="grid gap-5 @lg:grid-cols-2 @3xl:grid-cols-3">
            <Field><FieldLabel htmlFor="devis-invites">Invités</FieldLabel><QtyInput id="devis-invites" inputMode="numeric" qty={after.guests || undefined} onFocus={guests.onFocus} onQty={guests.onQty} unit="personnes" /></Field>
            <Field><FieldLabel htmlFor="devis-date">Date</FieldLabel><DayInput id="devis-date" day={after.date} min={today} onDay={(date) => set({ date })} />{after.date !== now.date ? <DateNote when={{ date: after.date, venue: d.event.venue }} today={today} free={free} /> : null}</Field>
            <Field data-invalid={badHours}>
              <FieldLabel htmlFor="devis-heures">Horaires</FieldLabel>
              <div className="flex items-center gap-2"><TimeInput id="devis-heures" aria-label="Heure de début" time={after.startTime} onTime={(v) => set({ startTime: v || undefined })} /><span aria-hidden className="text-muted-foreground">à</span><TimeInput aria-label="Heure de fin" time={after.endTime} onTime={(v) => set({ endTime: v || undefined })} /></div>
              {badHours ? <FieldError>Indiquez le début et la fin.</FieldError> : null}
            </Field>
            <Field><FieldLabel htmlFor="devis-remise">Remise</FieldLabel><MoneyInput id="devis-remise" cents={after.discountCents || undefined} onCents={(v) => set({ discountCents: v ?? 0 })} placeholder="0" /></Field>
            <Field className="@lg:col-span-2"><FieldLabel htmlFor="modif-note">Message au client</FieldLabel><Textarea id="modif-note" rows={2} maxLength={2000} value={note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Voici la modification dont nous avons parlé. Le reste de votre devis ne change pas." /></Field>
          </div>
        </Section>
        <LinesSection lines={after.lines} guests={after.guests} items={items} onLines={(f) => setForm((x) => ({ ...x, after: { ...x.after, lines: f(x.after.lines) } }))} />
        <Past d={d} />
      </Split>
      <BottomTotal label="Nouveau total TTC"><Money cents={total} /></BottomTotal>
      <Confirm
        open={window_ === "envoyer"} onOpenChange={(o) => !o && setWindow(null)} title={diff ? `Envoyer cette modification, ${formatCents(diff, { sign: true })} ?` : "Envoyer cette modification ?"}
        text={way ? `${d.client?.name} la recevra par e-mail et pourra l'accepter en ligne.` : d.mail === "manuel" ? "L'envoi automatique n'est pas encore branché : le message sera prêt à copier." : "Ce client n'a pas d'adresse e-mail : le lien sera prêt à copier."}
        confirm={way ? "Envoyer" : "Préparer le message"} onConfirm={() => id && void send.run({ id }, way ? "Modification envoyée." : "Modification prête. Il reste à transmettre le message au client.")}
      >
        <ul className="flex list-disc flex-col gap-1.5 pl-5">{isDay(after.date) && after.date !== now.date ? <li>La date du {longDay(now.date)} reste réservée jusqu&apos;à l&apos;accord. La nouvelle n&apos;est pas bloquée avant.</li> : null}<li>Rien ne change dans le dossier tant que le client n&apos;a pas accepté.</li></ul>
      </Confirm>
      <PaperForm key={String(window_ === "papier")} open={window_ === "papier"} onClose={() => setWindow(null)} client={d.client} title="Accord du client" text="Le solde et les commandes s'ajustent dès l'enregistrement." submit="Enregistrer l'accord" onSign={async (a) => {
        const ok = !!id && (await sign.run({ id, ...a }, "Modification acceptée : solde et commandes ajustés.")) !== undefined;
        if (ok) router.push(`/evenements/${d.event._id}`);
        return ok;
      }} />
      <Confirm open={window_ === "abandonner"} onOpenChange={(o) => !o && setWindow(null)} danger title="Abandonner cette modification ?" text="Ce que vous avez préparé sera effacé. Le devis signé ne change pas." confirm="Abandonner" onConfirm={() => void leave()} />
    </>
  );
}
const TARGET: Record<string, string> = { date: "devis-date", heures: "devis-heures", invites: "devis-invites", lignes: "devis-lignes", remise: "devis-remise" };

/** Prestataires dont la commande change, et de combien. */
function orderChanges(before: VendorCosts, after: VendorCosts): { name: string; cents: number }[] {
  const all = new Map([...before.vendors, ...after.vendors].map((v) => [v.vendorId, v.name]));
  const of = (c: VendorCosts, id: string) => c.vendors.find((v) => v.vendorId === id)?.cents ?? 0;
  return [...all].map(([id, name]) => ({ name, cents: of(after, id) - of(before, id) })).filter((o) => o.cents !== 0);
}
