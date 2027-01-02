"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { BanIcon, CheckIcon, EllipsisIcon, MailWarningIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton, CopyButton, DayInput, Facts, Money, MoneyInput, Panel, Pick, Rows, StatusBadge } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { telHref } from "@shared/contact";
import { dayInParis, longDay, relativeDay, shortDay } from "@shared/dates";
import { ORDER_STATUS, ORDER_STEPS, PAY_METHODS, type OrderStatus, type PayMethod } from "@shared/labels";
import { formatCents, formatQty } from "@shared/money";
import { FileField, FileLink, FormPanel, useFile, useKept, useOpenings } from "@/features/catalog/pieces";
import { MessagePanel } from "./message-form";
import { OrderForm } from "./order-form";

type Full = NonNullable<FunctionReturnType<typeof api.orders.get>>;
export type OrderStep = "envoyer" | "facture" | "payer" | "modifier";
/** Le geste qui mène à l'étape suivante. */
export const stepOf = (o: { status: OrderStatus; changed?: boolean }): Exclude<OrderStep, "modifier"> | "confirmer" | null =>
  ({ a_envoyer: "envoyer", envoyee: "confirmer", confirmee: "facture", facture: "payer", payee: null, annulee: o.changed ? "envoyer" : null } as const)[o.status];
export const stepLabel = (o: { status: OrderStatus; changed?: boolean }): string => (o.changed ? (o.status === "annulee" ? "Prévenir" : "Renvoyer") : ORDER_STATUS[o.status].next);
export const orderLabel = (o: { status: OrderStatus; changed?: boolean }) => (o.changed ? (o.status === "annulee" ? ({ label: "Annulation à annoncer", tone: "danger" } as const) : ({ label: "Modifiée, à renvoyer", tone: "warning" } as const)) : ORDER_STATUS[o.status]);

const link = "rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Une commande, ses étapes et le geste suivant. Utilisable depuis n'importe quel écran : `id` absent ou inconnu affiche un message.
 * `start` ouvre directement un geste.
 */
export function OrderPanel({ id, open, onClose, start }: { id: string | null; open: boolean; onClose: () => void; start?: OrderStep }) {
  const kept = useKept(id);
  const n = useOpenings(open);
  return kept ? <Inner key={`${kept}:${n}`} id={kept} open={open} onClose={onClose} start={start} /> : null;
}

function Inner({ id, open, onClose, start }: { id: string; open: boolean; onClose: () => void; start?: OrderStep }) {
  const d = useQuery(api.orders.get, { id });
  const [step, setStep] = useState<OrderStep | null>(start ?? null);
  const confirm = useSave(api.orders.confirm);
  const back = useSave(api.orders.back);
  const cancel = useSave(api.orders.cancel);
  const retry = useSave(api.outbox.retry);
  if (!d) return <Panel open={open} onClose={onClose} title={d === null ? "Commande introuvable" : "Commande"}>{d === null ? <p>Cette commande n&apos;existe plus.</p> : <Rows className="p-0" />}</Panel>;
  const { order: o, vendor, event } = d;
  const done = () => setStep(null);
  const name = vendor?.name ?? "Prestataire supprimé";
  const next = stepOf(o);
  // un lien direct vers un geste déjà fait montre simplement la commande
  const allowed = step === "modifier" ? ["a_envoyer", "envoyee", "confirmee"].includes(o.status) : step === "facture" ? ["envoyee", "confirmee", "facture"].includes(o.status) : step !== null && step === next;
  if (step === "envoyer" && allowed) return <SendStep d={d} open={open} onDone={done} />;
  if (step === "facture" && allowed) return <InvoiceStep d={d} open={open} onDone={done} />;
  if (step === "payer" && allowed) return <PayStep d={d} open={open} onDone={done} />;
  if (step === "modifier" && allowed) return <OrderForm open={open} order={o} onClose={done} onSaved={done} />;

  const gap = o.invoice ? o.invoice.cents - o.totalCents : 0;
  const isOpen = o.status === "a_envoyer" || o.status === "envoyee" || o.status === "confirmee";
  const act = () => (next === "confirmer" ? void confirm.run({ id: o._id }, "Commande confirmée.") : next && setStep(next));
  const primary = { envoyer: o.status === "annulee" ? "Prévenir de l'annulation" : o.changed ? "Renvoyer la commande" : "Envoyer la commande", confirmer: "Le prestataire a confirmé", facture: "Saisir la facture reçue", payer: "Marquer payée" };
  return (
    <Panel
      open={open} onClose={onClose} title={name} description={`Commande ${o.number}`}
      footer={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions" className="mr-auto"><EllipsisIcon /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuGroup>
                {o.status === "envoyee" ? <DropdownMenuItem onSelect={() => setStep("facture")}>Saisir la facture reçue</DropdownMenuItem> : null}
                {o.status === "facture" ? <DropdownMenuItem onSelect={() => setStep("facture")}>Corriger la facture</DropdownMenuItem> : null}
                {o.status !== "a_envoyer" ? <DropdownMenuItem disabled={o.status === "annulee" && event?.status === "annule"} onSelect={() => void back.run({ id: o._id }, o.status === "annulee" ? "Commande rétablie." : "Étape précédente rétablie.")}><Undo2Icon />{o.status === "annulee" ? "Rétablir la commande" : "Revenir à l'étape précédente"}</DropdownMenuItem> : null}
                {isOpen ? <DropdownMenuItem variant="destructive" onSelect={() => void cancel.run({ id: o._id }, o.status === "a_envoyer" && !o.changed ? "Commande annulée." : "Commande annulée. Il reste à prévenir le prestataire.")}><BanIcon />Annuler la commande</DropdownMenuItem> : null}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {isOpen ? <Button variant="outline" onClick={() => setStep("modifier")}>Modifier</Button> : null}
          {next ? <ActionButton pending={confirm.pending} onClick={act}>{primary[next]}</ActionButton> : null}
        </>
      }
    >
      {o.status === "annulee" ? <StatusBadge {...orderLabel(o)} /> : <Steps status={o.status} />}
      {o.changed ? (
        <Alert variant={o.status === "annulee" ? "danger" : "warning"}>
          <TriangleAlertIcon />
          <AlertTitle>{o.status === "annulee" ? "Le prestataire ne sait pas encore que c'est annulé" : "Cette commande a changé depuis son envoi"}</AlertTitle>
          <AlertDescription>{o.status === "annulee" ? "Prévenez-le pour qu'il libère la date." : "Renvoyez-la au prestataire pour qu'il ait la bonne version."}</AlertDescription>
        </Alert>
      ) : null}
      {d.mail?.status === "echec" ? (
        <Alert variant="danger" className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <MailWarningIcon />
          <div className="min-w-0 flex-1 basis-56">
            <AlertTitle>L&apos;e-mail n&apos;est pas parti</AlertTitle>
            <AlertDescription>Vérifiez l&apos;adresse {d.mail.to}, puis réessayez. Vous pouvez aussi copier le message.</AlertDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="outline" pending={retry.pending} onClick={() => void retry.run({ id: d.mail!._id }, "Nouvel essai dans quelques secondes.")}>Réessayer</ActionButton>
            <CopyButton text={d.mail.body} done="Message copié." />
          </div>
        </Alert>
      ) : null}
      <section className="flex flex-col gap-1">
        <h3 className="sr-only">Prestations commandées</h3>
        <ul className="divide-y">
          {o.lines.map((l, i) => (
            <li key={i} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0">
              <span className="min-w-0"><span className="font-medium">{l.name}</span><span className="tnum block text-xs text-muted-foreground">{formatQty(l.qty)} × {formatCents(l.unitCents)}</span></span>
              <Money cents={Math.round(l.qty * l.unitCents)} />
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between gap-4 border-t pt-3 font-semibold"><span>{o.invoice ? "Commandé HT" : "Total HT"}</span><Money cents={o.totalCents} /></div>
        {o.invoice ? (
          <>
            <div className="flex items-baseline justify-between gap-4 pt-1.5 font-semibold"><span>Facturé HT</span><Money cents={o.invoice.cents} /></div>
            <p className={cn("pt-1", gap > 0 ? "text-tone-copper" : gap < 0 ? "text-tone-green" : "text-muted-foreground")}>{gapText(gap)}</p>
          </>
        ) : null}
      </section>
      <Facts
        items={[
          { label: "Événement", value: event ? <Link className={link} href={`/evenements/${event._id}`}>{event.name}</Link> : "Aucun" },
          { label: "Pour le", value: o.neededOn ? longDay(o.neededOn) : undefined },
          { label: "Prestataire", value: vendor ? <Link className={link} href={`/prestataires/${vendor._id}`}>{name}</Link> : undefined },
          { label: "Téléphone", value: vendor?.phone ? <a className={link} href={telHref(vendor.phone)}>{vendor.phone}</a> : undefined },
          { label: "Envoyée le", value: o.sentAt ? `${shortDay(dayInParis(o.sentAt))}${d.mail?.status === "attente" ? ", e-mail en cours d'envoi" : d.mail?.status === "envoye" ? `, à ${d.mail.to}` : ""}` : undefined },
          { label: "Confirmée le", value: o.confirmedAt ? shortDay(dayInParis(o.confirmedAt)) : undefined },
          { label: "Facture", value: o.invoice ? (o.invoice.ref || "Sans numéro") : undefined },
          { label: "Fichier", value: d.file ? <FileLink file={d.file}>Ouvrir la facture</FileLink> : undefined },
          { label: "À payer avant le", value: o.status === "facture" && o.invoice?.dueOn ? <DueDay day={o.invoice.dueOn} /> : undefined },
          { label: "Payée le", value: o.paidOn ? `${shortDay(o.paidOn)}${o.paidBy ? `, ${PAY_METHODS[o.paidBy].toLowerCase()}` : ""}` : undefined },
        ]}
      />
      {o.note ? <section className="flex flex-col gap-1"><h3 className="font-semibold">Précisions</h3><p className="whitespace-pre-line text-muted-foreground">{o.note}</p></section> : null}
    </Panel>
  );
}

export const gapText = (gap: number): string => (gap === 0 ? "Identique à la commande." : `${formatCents(Math.abs(gap))} de ${gap > 0 ? "plus" : "moins"} que la commande.`);
export function DueDay({ day }: { day: string }) {
  const late = day < useToday();
  return <span className={late ? "text-tone-copper" : undefined}>{shortDay(day)}{late ? `, en retard (${relativeDay(day)})` : ""}</span>;
}

function Steps({ status }: { status: OrderStatus }) {
  const at = ORDER_STEPS.indexOf(status as (typeof ORDER_STEPS)[number]);
  return (
    <ol aria-label="Étapes de la commande" className="grid grid-cols-5 gap-1.5">
      {ORDER_STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined} className="flex min-w-0 flex-col gap-1.5">
          <span aria-hidden className={cn("h-1.5 rounded-full", i <= at ? "bg-primary" : "bg-secondary")} />
          <span className={cn("text-xs leading-tight", i === at ? "font-semibold" : "text-muted-foreground max-sm:sr-only")}>{i < at ? <CheckIcon aria-hidden className="mr-1 inline size-3 text-primary" /> : null}{ORDER_STATUS[s].label}</span>
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------------------------------------ gestes

function SendStep({ d, open, onDone }: { d: Full; open: boolean; onDone: () => void }) {
  const draft = useQuery(api.orders.draft, { id: d.order._id });
  const send = useSave(api.orders.send);
  const cancelled = d.order.status === "annulee";
  const title = cancelled ? "Prévenir de l'annulation" : d.order.changed ? "Renvoyer la commande" : "Envoyer la commande";
  if (!draft) return <Panel open={open} onClose={onDone} title={title}><Rows className="p-0" /></Panel>;
  const name = d.vendor?.name ?? "";
  return (
    <MessagePanel
      open={open} onClose={onDone} draft={draft} name={`${name}, commande ${d.order.number}`} phone={d.vendor?.phone} title={title} sent={cancelled ? "Je l'ai prévenu" : "Marquer comme envoyée"} pending={send.pending}
      onSend={async (s) => {
        const ok = await send.run({ id: d.order._id, ...s }, cancelled ? `${name} est prévenu de l'annulation.` : `Commande envoyée à ${name}.`);
        if (ok !== undefined) onDone();
      }}
    />
  );
}

function InvoiceStep({ d, open, onDone }: { d: Full; open: boolean; onDone: () => void }) {
  const { order: o } = d;
  const save = useSave(api.orders.invoice);
  const file = useFile();
  const [picked, setPicked] = useState<File | null>(null);
  const [cents, setCents] = useState<number | undefined>(o.invoice?.cents ?? o.totalCents);
  const [ref, setRef] = useState(o.invoice?.ref ?? "");
  const [dueOn, setDue] = useState(o.invoice ? (o.invoice.dueOn ?? "") : d.suggestedDue);
  const [tried, setTried] = useState(false);
  const submit = async () => {
    setTried(true);
    if (cents === undefined) return;
    const upload = picked ? await file.upload(picked) : undefined;
    if (upload === null) return;
    const ok = await save.run({ id: o._id, ref, cents, dueOn: dueOn || undefined, upload }, o.invoice ? "Facture corrigée." : "Facture enregistrée.");
    if (ok !== undefined) onDone();
  };
  return (
    <FormPanel open={open} onClose={onDone} onSubmit={() => void submit()} title={o.invoice ? "Corriger la facture" : "Facture reçue"} description={`${d.vendor?.name ?? ""}, commande ${o.number}`} submit="Enregistrer la facture" pending={save.pending || file.pending}>
      <FieldGroup>
        <Field data-invalid={(tried && cents === undefined) || undefined}>
          <FieldLabel htmlFor="i-cents">Montant HT de la facture</FieldLabel>
          <MoneyInput id="i-cents" cents={cents} onCents={setCents} aria-invalid={tried && cents === undefined} />
          {cents === undefined ? <FieldError>{tried ? "Indiquez le montant hors taxes de la facture." : null}</FieldError> : <FieldDescription role="status" className={cn(cents > o.totalCents && "text-tone-copper")}>Commandé : {formatCents(o.totalCents)} HT. {gapText(cents - o.totalCents)}</FieldDescription>}
        </Field>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="i-ref">Numéro de la facture</FieldLabel>
            <Input id="i-ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} autoComplete="off" />
          </Field>
          <Field>
            <FieldLabel htmlFor="i-due">À payer avant le</FieldLabel>
            <DayInput id="i-due" day={dueOn} onDay={setDue} />
            {d.vendor?.payTerms ? <FieldDescription>Conditions : {d.vendor.payTerms.toLowerCase()}.</FieldDescription> : null}
          </Field>
        </div>
        <FileField label="Fichier de la facture" file={picked} current={d.file} onFile={setPicked} />
      </FieldGroup>
    </FormPanel>
  );
}

function PayStep({ d, open, onDone }: { d: Full; open: boolean; onDone: () => void }) {
  const today = useToday();
  const pay = useSave(api.orders.pay);
  const [on, setOn] = useState(today);
  const [by, setBy] = useState<PayMethod>("virement");
  const bad: ReactNode = !on ? "Indiquez la date du paiement." : on > today ? "Cette date est dans le futur." : null;
  const submit = async () => {
    if (bad) return;
    const ok = await pay.run({ id: d.order._id, on, by }, "Facture marquée payée.");
    if (ok !== undefined) onDone();
  };
  return (
    <FormPanel open={open} onClose={onDone} onSubmit={() => void submit()} title="Facture payée" description={`${d.vendor?.name ?? ""}, commande ${d.order.number}`} submit="Marquer payée" pending={pay.pending}>
      <p className="text-2xl font-semibold tracking-tight"><Money cents={d.order.invoice?.cents ?? d.order.totalCents} /> HT</p>
      <FieldGroup>
        <Field data-invalid={!!bad || undefined}>
          <FieldLabel htmlFor="y-on">Payée le</FieldLabel>
          <DayInput id="y-on" day={on} onDay={setOn} max={today} aria-invalid={!!bad} />
          <FieldError>{bad}</FieldError>
        </Field>
        <Field>
          <FieldLabel htmlFor="y-by">Moyen de paiement</FieldLabel>
          <Pick id="y-by" value={by} onChange={setBy} options={Object.entries(PAY_METHODS).map(([value, label]) => ({ value: value as PayMethod, label }))} />
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}
