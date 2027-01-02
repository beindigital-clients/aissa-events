"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveIcon, ArchiveRestoreIcon, FileTextIcon, MailIcon, MessageCircleIcon, PencilIcon, PhoneIcon, UserXIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, EmptyState, Facts, Money, Panel, Rows, Stats, StatusBadge } from "@/components/kit";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { mailHref, telHref, whatsappHref } from "@shared/contact";
import { dayInParis, frenchTime, shortDay } from "@shared/dates";
import { EVENT_STATUS, INVOICE_KIND, QUOTE_STATUS, REQUEST_STATUS, invoiceLabel } from "@shared/labels";
import { formatCents } from "@shared/money";
import { ClientFields, EMPTY_CLIENT, SimilarClient, clientErrors, draftOf, useSimilar, type ClientDraft } from "./client-form";

type Data = NonNullable<FunctionReturnType<typeof api.clients.get>>;

export function ClientPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useQuery(api.clients.get, { id });
  const [editing, setEditing] = useState(false);
  if (data && editing) return <ClientEditor client={data.client} onClose={onClose} onDone={() => setEditing(false)} />;
  if (!data)
    return (
      <Panel open wide onClose={onClose} title={data === null ? "Client introuvable" : "Client"}>
        {data === null ? <EmptyState icon={UserXIcon} title="Cette fiche n'existe plus" action={<Button variant="outline" onClick={onClose}>Revenir aux clients</Button>} /> : <Rows n={6} className="p-0" />}
      </Panel>
    );
  return <Sheet data={data} onClose={onClose} onEdit={() => setEditing(true)} />;
}

function Sheet({ data, onClose, onEdit }: { data: Data; onClose: () => void; onEdit: () => void }) {
  const today = useToday();
  const { client: c, totals } = data;
  const archive = useSave(api.clients.setArchived);
  const wa = c.phone ? whatsappHref(c.phone) : null;
  return (
    <Panel
      open
      wide
      onClose={onClose}
      title={c.name}
      description={[c.kind === "entreprise" ? "Entreprise" : "Particulier", c.contactName].filter(Boolean).join(", ")}
      footer={
        <>
          <ActionButton variant="ghost" className="mr-auto" icon={c.archivedAt ? ArchiveRestoreIcon : ArchiveIcon} pending={archive.pending} onClick={() => void archive.run({ id: c._id, archived: !c.archivedAt }, c.archivedAt ? "Client remis dans la liste." : "Client archivé.")}>{c.archivedAt ? "Remettre dans la liste" : "Archiver"}</ActionButton>
          <Button variant="outline" onClick={onEdit}><PencilIcon data-icon="inline-start" />Modifier</Button>
          <Button asChild><Link href={`/devis/nouveau?client=${c._id}`}><FileTextIcon data-icon="inline-start" />Nouveau devis</Link></Button>
        </>
      }
    >
      {c.archivedAt ? <Alert role="status"><ArchiveIcon /><AlertTitle>Ce client est archivé : il n&apos;apparaît plus dans la liste.</AlertTitle></Alert> : null}
      {c.phone || c.email ? (
        <div className="flex flex-wrap gap-2">
          {c.phone ? <Button asChild variant="outline"><a href={telHref(c.phone)}><PhoneIcon data-icon="inline-start" />Appeler</a></Button> : null}
          {wa ? <Button asChild variant="outline"><a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircleIcon data-icon="inline-start" />WhatsApp</a></Button> : null}
          {c.email ? <Button asChild variant="outline"><a href={mailHref(c.email)}><MailIcon data-icon="inline-start" />Écrire</a></Button> : null}
        </div>
      ) : null}
      <Stats
        items={[
          { label: "Total signé", value: formatCents(totals.soldCents) },
          { label: "Déjà payé", value: formatCents(totals.paidCents), tone: totals.paidCents > 0 ? "success" : "default" },
          totals.dueCents < 0 ? { label: "À lui rembourser", value: formatCents(-totals.dueCents), tone: "danger" } : { label: "Reste à payer", value: formatCents(totals.dueCents) },
        ]}
      />
      <Facts
        items={[
          { label: "Téléphone", value: c.phone ? <span className="tnum">{c.phone}</span> : <Missing onEdit={onEdit} /> },
          { label: "E-mail", value: c.email ? <span className="wrap-anywhere">{c.email}</span> : <Missing onEdit={onEdit} /> },
          { label: "Adresse", value: c.address ? <span className="whitespace-pre-line">{c.address}</span> : <Missing onEdit={onEdit} /> },
          { label: "SIRET", value: c.siret },
        ]}
      />
      <Group title="Événements" empty="Aucun événement." count={data.events.length}>
        {data.events.map((e) => <Line key={e._id} href={e.kind === "visite" ? "/evenements" : `/evenements/${e._id}`} title={e.name} detail={`${shortDay(e.date, today)}${e.kind === "visite" ? (e.startTime ? `, ${frenchTime(e.startTime)}` : "") : `, ${e.guests} invités`}`} cents={e.kind === "visite" ? undefined : e.totalCents} badge={<StatusBadge {...EVENT_STATUS[e.status]} />} />)}
      </Group>
      <Group title="Devis" empty="Aucun devis." count={data.quotes.length}>
        {data.quotes.map((q) => <Line key={q._id} href={`/devis?fiche=${q._id}`} title={q.number} detail={`${q.eventName || "Événement sans nom"}, ${q.eventDate ? shortDay(q.eventDate, today) : "date à préciser"}`} cents={q.totalCents} badge={<StatusBadge {...QUOTE_STATUS[q.status]} />} />)}
      </Group>
      <Group title="Factures" empty="Aucune facture." count={data.invoices.length}>
        {data.invoices.map((i) => <Line key={i._id} href={`/devis?vue=factures&fiche=${i._id}`} title={INVOICE_KIND[i.kind]} detail={[i.number, i.paidOn ? `${i.kind === "avoir" ? "remboursé" : "payée"} le ${shortDay(i.paidOn, today)}` : i.kind === "avoir" ? undefined : `à régler avant le ${shortDay(i.dueOn, today)}`].filter(Boolean).join(", ")} cents={i.amountCents} badge={<StatusBadge {...invoiceLabel(i, today)} />} />)}
      </Group>
      {data.requests.length ? (
        <Group title="Demandes" empty="" count={data.requests.length}>
          {data.requests.map((r) => <Line key={r._id} href={`/demandes?fiche=${r._id}`} title={r.eventType} detail={`Reçue le ${shortDay(dayInParis(r.receivedAt), today)}`} badge={<StatusBadge {...REQUEST_STATUS[r.status]} />} />)}
        </Group>
      ) : null}
      <Notes key={c._id} id={c._id} value={c.notes ?? ""} />
    </Panel>
  );
}

const Missing = ({ onEdit }: { onEdit: () => void }) => <Button variant="link" className="h-auto p-0" onClick={onEdit}>Ajouter</Button>;

function Group({ title, empty, count, children }: { title: string; empty: string; count: number; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-base font-semibold">{title}</h3>
      {count ? <ul className="flex flex-col divide-y border-y">{children}</ul> : <p className="text-muted-foreground">{empty}</p>}
    </section>
  );
}
function Line({ href, title, detail, cents, badge }: { href: string; title: string; detail: string; cents?: number; badge: ReactNode }) {
  return (
    <li>
      <Link href={href} className="-mx-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-3 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="flex min-w-40 flex-1 flex-col">
          <span className="font-medium wrap-anywhere">{title}</span>
          <span className="block text-muted-foreground wrap-anywhere first-letter:uppercase">{detail}</span>
        </span>
        <span className="ml-auto flex items-center gap-4">
          {cents === undefined ? null : <Money cents={cents} className="font-medium" />}
          <span className="flex min-w-24 justify-end">{badge}</span>
        </span>
      </Link>
    </li>
  );
}

/** Notes écrites mais pas encore enregistrées : elles se retrouvent si la fiche a été fermée trop vite. */
const unsaved = new Map<string, string>();

/** Notes libres, enregistrées par un bouton : rien ne se perd sans que ce soit dit. */
function Notes({ id, value }: { id: Id<"clients">; value: string }) {
  const field = useId();
  const [draft, setText] = useState<string | null>(() => unsaved.get(id) ?? null);
  const setDraft = (t: string | null) => {
    setText(t);
    if (t === null) unsaved.delete(id);
    else unsaved.set(id, t);
  };
  const save = useSave(api.clients.setNotes);
  const text = draft ?? value;
  const submit = async () => {
    if ((await save.run({ id, notes: text }, "Notes enregistrées.")) !== undefined) setDraft(null);
  };
  return (
    <section className="flex flex-col gap-2">
      <label htmlFor={field} className="text-base font-semibold">Notes</label>
      <Textarea id={field} rows={4} value={text} maxLength={5000} onChange={(e) => setDraft(e.target.value)} placeholder="Goûts, allergies, personnes à prévenir" />
      {draft !== null && draft !== value ? (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDraft(null)}>Ne pas garder</Button>
          <ActionButton pending={save.pending} onClick={() => void submit()}>Enregistrer les notes</ActionButton>
        </div>
      ) : null}
    </section>
  );
}

/** Création ou modification. Un client qui existe déjà est signalé avant l'enregistrement. */
export function ClientEditor({ client, onClose, onDone }: { client?: Data["client"]; onClose: () => void; onDone: (id: Id<"clients">) => void }) {
  const p = useId();
  const [draft, setDraft] = useState<ClientDraft>(() => (client ? draftOf(client) : EMPTY_CLIENT));
  const [tried, setTried] = useState(false);
  const create = useSave(api.clients.create);
  const update = useSave(api.clients.update);
  const pending = create.pending || update.pending;
  const similar = useSimilar(draft, client?._id);
  const errors = clientErrors(draft);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = Object.keys(errors)[0];
    if (first) return document.getElementById(`${p}-${first}`)?.focus();
    if (pending) return;
    if (client) {
      if ((await update.run({ id: client._id, ...draft }, "Client modifié.")) !== undefined) onDone(client._id);
    } else {
      const id = await create.run({ ...draft, anyway: !!similar }, "Client créé.");
      if (id) onDone(id);
    }
  };
  return (
    <Panel
      open
      wide={!!client}
      onClose={onClose}
      title={client ? `Modifier ${client.name}` : "Nouveau client"}
      footer={
        <>
          <Button variant="outline" onClick={client ? () => onDone(client._id) : onClose}>Revenir</Button>
          <ActionButton type="submit" form={`${p}-form`} pending={pending}>{client ? "Enregistrer" : similar ? "Créer quand même" : "Créer le client"}</ActionButton>
        </>
      }
    >
      <form id={`${p}-form`} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
        <ClientFields focus={!client} prefix={p} draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} errors={tried ? errors : {}} />
        {similar ? <SimilarClient found={similar} /> : null}
      </form>
    </Panel>
  );
}
