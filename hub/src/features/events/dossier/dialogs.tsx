"use client";

import { useId, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Confirm, DayInput, Money, MoneyInput, Pick, TimeInput } from "@/components/kit";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileField, FormPanel, useFile } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { isDay, isTime, longDay } from "@shared/dates";
import { INVOICE_KIND, PAY_METHODS, ROOMS, type PayMethod } from "@shared/labels";
import { formatCents } from "@shared/money";
import { owed } from "./invoice-actions";
import { MessageDialog, useDossier, type Window } from "./shared";

export const METHODS = Object.entries(PAY_METHODS).map(([value, label]) => ({ value: value as PayMethod, label }));

export function Dialogs({ window: w, onClose }: { window: Window; onClose: () => void }) {
  const { d } = useDossier();
  switch (w?.kind) {
    case "caution_recevoir":
      return <ReceiveCaution onClose={onClose} />;
    case "caution_rendre":
      return <ReturnCaution onClose={onClose} />;
    case "details":
      return <Details onClose={onClose} />;
    case "annuler":
      return <CancelEvent onClose={onClose} />;
    case "payer":
      return <Pay id={w.invoiceId} onClose={onClose} />;
    case "message":
      return <MessageDialog text={w.text} subject={d.event.name} to={d.client} onClose={onClose} />;
    default:
      return null;
  }
}

function ReceiveCaution({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.dossier.receiveCaution);
  const [cents, setCents] = useState<number | undefined>(d.event.caution.cents || undefined);
  const [method, setMethod] = useState<PayMethod>("cheque");
  const [on, setOn] = useState(d.today);
  const [tried, setTried] = useState(false);
  const badDay = !isDay(on) || on > d.today;
  const submit = async () => {
    setTried(true);
    if (!cents || badDay) return;
    if ((await save.run({ id: d.event._id, cents, method, on }, `Caution de ${formatCents(cents)} enregistrée.`)) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title="Recevoir la caution" description={d.client?.name} submit="Enregistrer la caution" pending={save.pending}>
      <FieldGroup>
        <Field data-invalid={tried && !cents}>
          <FieldLabel htmlFor={`${ids}-c`}>Montant reçu</FieldLabel>
          <MoneyInput id={`${ids}-c`} cents={cents} onCents={setCents} className="w-40" aria-invalid={tried && !cents} />
          {tried && !cents ? <FieldError>Indiquez le montant reçu.</FieldError> : null}
        </Field>
        <Field><FieldLabel htmlFor={`${ids}-m`}>Moyen</FieldLabel><Pick id={`${ids}-m`} value={method} onChange={setMethod} options={METHODS} /></Field>
        <Field data-invalid={tried && badDay}>
          <FieldLabel htmlFor={`${ids}-d`}>Reçue le</FieldLabel>
          <DayInput id={`${ids}-d`} day={on} onDay={setOn} max={d.today} aria-invalid={tried && badDay} />
          {tried && badDay ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}

function ReturnCaution({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.dossier.returnCaution);
  const damage = (d.sortie?.rooms ?? []).filter((r) => r.state === "probleme");
  const [kept, setKept] = useState<number | undefined>(d.suggestedKeepCents);
  const [reason, setReason] = useState(d.suggestedKeepCents ? damage.filter((r) => r.costCents).map((r) => `${ROOMS.find((x) => x.key === r.key)?.name ?? "Pièce"} : ${r.note ?? "dégât constaté"}`).join("\n") : "");
  const [on, setOn] = useState(d.today);
  const [tried, setTried] = useState(false);
  const total = d.event.caution.cents;
  const k = kept ?? 0;
  const errors = { kept: k > total ? `La caution est de ${formatCents(total)}.` : "", reason: k > 0 && !reason.trim() ? "Expliquez la retenue : le client la lira." : "", day: !isDay(on) || on > d.today ? "Choisissez un jour déjà passé, ou aujourd'hui." : d.event.caution.receivedOn && on < d.event.caution.receivedOn ? "La caution n'était pas encore reçue ce jour-là." : "" };
  const submit = async () => {
    setTried(true);
    if (errors.kept || errors.reason || errors.day) return;
    if ((await save.run({ id: d.event._id, keptCents: k, reason, on }, k === total ? "Caution retenue en entier." : `${formatCents(total - k)} rendus à ${d.client?.name ?? "votre client"}.`)) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title="Rendre la caution" description={d.client?.name} submit={k >= total ? "Retenir toute la caution" : `Rendre ${formatCents(total - k)}`} pending={save.pending}>
      {d.sortie?.signature ? null : <p className="rounded-lg bg-tone-amber-soft px-4 py-3 text-tone-amber">L&apos;état des lieux de sortie n&apos;est pas signé.</p>}
      <FieldGroup>
        <Field data-invalid={!!errors.kept}>
          <FieldLabel htmlFor={`${ids}-k`}>À retenir</FieldLabel>
          <MoneyInput id={`${ids}-k`} cents={kept} onCents={setKept} className="w-40" aria-invalid={!!errors.kept} />
          {errors.kept ? <FieldError>{errors.kept}</FieldError> : <FieldDescription>{damage.length ? `L'état des lieux de sortie chiffre les dégâts à ${formatCents(d.suggestedKeepCents)}.` : "Aucun dégât constaté à la sortie."}</FieldDescription>}
        </Field>
        {k > 0 ? (
          <Field data-invalid={tried && !!errors.reason}>
            <FieldLabel htmlFor={`${ids}-r`}>Raison de la retenue</FieldLabel>
            <Textarea id={`${ids}-r`} value={reason} onChange={(x) => setReason(x.target.value)} rows={3} maxLength={500} aria-invalid={tried && !!errors.reason} />
            {tried && errors.reason ? <FieldError>{errors.reason}</FieldError> : null}
          </Field>
        ) : null}
        <Field data-invalid={tried && !!errors.day}>
          <FieldLabel htmlFor={`${ids}-d`}>Rendue le</FieldLabel>
          <DayInput id={`${ids}-d`} day={on} onDay={setOn} max={d.today} aria-invalid={tried && !!errors.day} />
          {tried && errors.day ? <FieldError>{errors.day}</FieldError> : null}
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}

function Pay({ id, onClose }: { id: string; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.invoices.pay);
  const [on, setOn] = useState(d.today);
  const [by, setBy] = useState<PayMethod>("virement");
  const [tried, setTried] = useState(false);
  const i = d.invoices.find((x) => x._id === id);
  if (!i) return null;
  const bad = !isDay(on) || on > d.today;
  const refund = i.kind === "avoir";
  const submit = async () => {
    setTried(true);
    if (bad) return;
    if ((await save.run({ id: id as Id<"invoices">, on, by }, refund ? "Remboursement enregistré." : `${INVOICE_KIND[i.kind]} marqué payé.`)) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title={refund ? "Enregistrer le remboursement" : "Enregistrer le paiement"} description={i.label} submit={refund ? "Marquer remboursé" : "Marquer payée"} pending={save.pending}>
      <p className="text-3xl font-semibold tracking-tight"><Money cents={Math.abs(owed(d, id))} /></p>
      <FieldGroup>
        <Field data-invalid={tried && bad}>
          <FieldLabel htmlFor={`${ids}-d`}>{refund ? "Remboursé le" : "Reçu le"}</FieldLabel>
          <DayInput id={`${ids}-d`} day={on} onDay={setOn} max={d.today} aria-invalid={tried && bad} />
          {tried && bad ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}
        </Field>
        <Field><FieldLabel htmlFor={`${ids}-m`}>Moyen de paiement</FieldLabel><Pick id={`${ids}-m`} value={by} onChange={setBy} options={METHODS} /></Field>
      </FieldGroup>
    </FormPanel>
  );
}

function Details({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const e = d.event;
  const save = useSave(api.dossier.saveDetails);
  const [name, setName] = useState(e.name);
  const [start, setStart] = useState(e.startTime ?? "");
  const [end, setEnd] = useState(e.endTime ?? "");
  const [address, setAddress] = useState(e.venueAddress ?? "");
  const badTime = !start !== !end || (!!start && !isTime(start)) || (!!end && !isTime(end));
  const submit = async () => {
    if (!name.trim() || badTime) return;
    if ((await save.run({ id: e._id, name, startTime: start, endTime: end, venueAddress: address }, "Informations enregistrées.")) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title="Nom et horaires" description="La date, les invités et les prestations se changent par une modification du devis." submit="Enregistrer" pending={save.pending}>
      <FieldGroup>
        <Field data-invalid={!name.trim()}>
          <FieldLabel htmlFor={`${ids}-n`}>Nom de l&apos;événement</FieldLabel>
          <Input id={`${ids}-n`} value={name} onChange={(x) => setName(x.target.value)} maxLength={120} aria-invalid={!name.trim()} />
          {name.trim() ? null : <FieldError>Donnez un nom à cet événement.</FieldError>}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field data-invalid={badTime}><FieldLabel htmlFor={`${ids}-s`}>De</FieldLabel><TimeInput id={`${ids}-s`} time={start} onTime={setStart} aria-invalid={badTime} /></Field>
          <Field data-invalid={badTime}><FieldLabel htmlFor={`${ids}-e`}>À</FieldLabel><TimeInput id={`${ids}-e`} time={end} onTime={setEnd} aria-invalid={badTime} /></Field>
          <p className={badTime ? "col-span-2 text-destructive" : "col-span-2 text-muted-foreground"}>{badTime ? "Indiquez l'heure de début et l'heure de fin." : "Une fin après minuit est comprise : 15 h à 3 h, par exemple."}</p>
        </div>
        {e.venue === "exterieur" ? <Field><FieldLabel htmlFor={`${ids}-a`}>Adresse du lieu</FieldLabel><Textarea id={`${ids}-a`} value={address} onChange={(x) => setAddress(x.target.value)} rows={3} maxLength={300} /></Field> : null}
      </FieldGroup>
    </FormPanel>
  );
}

/** Ce que l'annulation entraîne, chiffré, avant de la confirmer. */
function CancelEvent({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.dossier.cancel);
  const [reason, setReason] = useState("");
  const sum = (l: typeof d.invoices) => formatCents(l.reduce((a, i) => a + i.amountCents, 0));
  const due = d.invoices.filter((i) => i.status === "emise" && i.kind !== "avoir");
  const planned = d.invoices.filter((i) => i.status === "prevue");
  const paid = d.invoices.filter((i) => i.status === "payee");
  const orders = d.orders.filter((o) => ["a_envoyer", "envoyee", "confirmee"].includes(o.status));
  const told = orders.filter((o) => o.status !== "a_envoyer" || o.changed);
  const billed = d.orders.filter((o) => o.status === "facture");
  const facts = [
    `Le ${longDay(d.event.date)} redevient libre.`,
    ...(d.event.status === "option" && d.quote ? [`Le devis ${d.quote.number} est annulé : le client ne peut plus le signer.`] : []),
    ...(planned.length ? [`${sum(planned)} prévus ne seront pas facturés.`] : []),
    ...(due.length ? [`Un avoir annule ${due.length > 1 ? "les factures impayées" : "la facture impayée"}, ${sum(due)}.`] : []),
    ...(paid.length ? [`Les ${sum(paid)} déjà reçus restent enregistrés. Un remboursement se décide à part, selon le contrat.`] : []),
    ...(orders.length ? [`${orders.length > 1 ? `${orders.length} commandes sont annulées` : "Une commande est annulée"}${told.length ? `. À prévenir vous-même : ${[...new Set(told.map((o) => o.vendor))].join(", ")}` : ""}.`] : []),
    ...(billed.length ? [`${billed.length > 1 ? `${billed.length} factures` : "Une facture"} de prestataire ${billed.length > 1 ? "restent" : "reste"} à payer.`] : []),
    ...(d.event.caution.status === "recue" ? [`La caution de ${formatCents(d.event.caution.cents)} est à rendre : faites-le avant d'annuler.`] : []),
    "Le client n'est pas prévenu automatiquement.",
  ];
  return (
    <Confirm open onOpenChange={(o) => !o && onClose()} danger title={`Annuler « ${d.event.name} » ?`} text="Voici ce qui va se passer." confirm="Annuler l'événement" onConfirm={() => void save.run({ id: d.event._id, reason }, "Événement annulé.").then((r) => r !== undefined && onClose())}>
      <ul className="flex list-disc flex-col gap-1.5 pl-5">{facts.map((f) => <li key={f}>{f}</li>)}</ul>
      <Field><FieldLabel htmlFor={`${ids}-r`}>Raison, pour vous en souvenir</FieldLabel><Input id={`${ids}-r`} value={reason} onChange={(x) => setReason(x.target.value)} maxLength={500} placeholder="Report, désistement" /></Field>
    </Confirm>
  );
}

/** Accord donné sur papier ou de vive voix : la modification s'applique. */
export function PaperPanel({ id, onClose }: { id: Id<"amendments">; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.amendments.signPaper);
  const file = useFile();
  const [name, setName] = useState(d.client?.contactName ?? d.client?.name ?? "");
  const [day, setDay] = useState(d.today);
  const [doc, setDoc] = useState<File | null>(null);
  const bad = !isDay(day) || day > d.today;
  const submit = async () => {
    if (!name.trim() || bad) return;
    const sent = doc ? await file.upload(doc) : null;
    if (doc && !sent) return;
    if ((await save.run({ id, name, day, storageId: sent?.storageId, fileName: sent?.name }, "Modification acceptée : solde et commandes ajustés.")) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title="Accord du client" description="Le solde et les commandes s'ajustent dès l'enregistrement." submit="Enregistrer l'accord" pending={save.pending || file.pending}>
      <FieldGroup>
        <Field data-invalid={!name.trim()}><FieldLabel htmlFor={`${ids}-n`}>Accepté par</FieldLabel><Input id={`${ids}-n`} value={name} onChange={(x) => setName(x.target.value)} maxLength={120} aria-invalid={!name.trim()} />{name.trim() ? null : <FieldError>Indiquez un nom.</FieldError>}</Field>
        <Field data-invalid={bad}><FieldLabel htmlFor={`${ids}-d`}>Le</FieldLabel><DayInput id={`${ids}-d`} day={day} onDay={setDay} max={d.today} aria-invalid={bad} />{bad ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}</Field>
        <FileField label="Document signé, si vous en avez un" file={doc} onFile={setDoc} />
      </FieldGroup>
    </FormPanel>
  );
}
