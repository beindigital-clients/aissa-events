"use client";

/** La fiche d'une facture : l'émettre, l'envoyer, suivre son paiement. Une facture émise ne change jamais. */
import { useId, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { BellIcon, CircleCheckIcon, EllipsisIcon, FileMinusIcon, FileXIcon, LinkIcon, SendIcon, UndoIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { ActionButton, Choice, Confirm, DayInput, EmptyState, Facts, Money, MoneyInput, Panel, Pick, Rows, StatusBadge } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormPanel } from "@/features/catalog/pieces";
import { PdfButton } from "@/features/documents/download";
import { factureData } from "@/features/documents/types";
import { Unsent } from "@/features/quotes/parts";
import { useSave } from "@/lib/save";
import { useToday } from "@/lib/today";
import { capital, isDay, longDay, momentLabel, relativeDay, shortDay } from "@shared/dates";
import { INVOICE_KIND, PAY_METHODS, invoiceLabel, type PayMethod } from "@shared/labels";
import { formatCents, toHt } from "@shared/money";

type Data = NonNullable<ReturnType<typeof useQuery<typeof api.invoices.get>>>;
const METHODS = Object.entries(PAY_METHODS).map(([value, label]) => ({ value: value as PayMethod, label }));
const link = "rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

export function InvoicePanel({ id, open, onClose, onOpen }: { id: string | null; open: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  const d = useQuery(api.invoices.get, id ? { id } : "skip");
  if (!d) return <Panel open={open} onClose={onClose} title="Facture">{d === null ? <EmptyState icon={FileXIcon} title="Cette facture n'existe plus" action={<Button variant="outline" onClick={onClose}>Revenir à la liste</Button>} /> : <Rows className="p-0" />}</Panel>;
  return <Sheet key={d.invoice._id} d={d} open={open} onClose={onClose} onOpen={onOpen} />;
}

function Sheet({ d, open, onClose, onOpen }: { d: Data; open: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  const today = useToday();
  const { invoice: i } = d;
  const id = i._id;
  const refund = i.kind === "avoir";
  const name = d.client?.name ?? i.clientSnapshot?.name ?? "votre client";
  const [asking, setAsking] = useState<"payer" | "avoir" | "emettre" | "impayer" | null>(null);
  const issue = useSave(api.invoices.issue);
  const send = useSave(api.invoices.send);
  const remind = useSave(api.invoices.remind);
  const unpay = useSave(api.invoices.unpay);
  // l'avoir d'une facture encore à régler vient en moins : il n'y a rien à rembourser
  const deducted = refund && i.status === "emise" && d.ref?.status === "emise";
  const ready = (done: string) => (d.mail === "email" ? done : "Message prêt à copier, en haut de cette fiche.");
  const late = i.status === "emise" && !refund && i.dueOn < today;
  const settled = i.status === "emise" && !refund && d.owedCents <= 0;
  const copyLink = () => void navigator.clipboard.writeText(d.link).then(() => toast.success("Lien copié."), () => toast.error("La copie n'a pas fonctionné."));
  const pay = <Button onClick={() => setAsking("payer")}><CircleCheckIcon data-icon="inline-start" />{refund ? "Marquer remboursé" : "Marquer payée"}</Button>;
  const mailIt = d.mail === "sans_adresse" ? null : <ActionButton variant="outline" icon={SendIcon} pending={send.pending} onClick={() => void send.run({ id }, ready(`Facture envoyée à ${name}.`))}>{d.sentAt ? "Renvoyer" : "Envoyer"}</ActionButton>;
  const item = "min-h-10";
  return (
    <>
      <Panel
        open={open} onClose={onClose} title={`${INVOICE_KIND[i.kind]}${i.number ? ` ${i.number}` : ""}`} description={`${d.event?.name ?? i.label}, ${name}`}
        footer={
          i.status === "annulee" ? undefined : (
            <>
              {i.status === "prevue" ? null : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Autres actions" className="mr-auto"><EllipsisIcon /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuGroup>
                      {i.status === "emise" && !refund && d.mail !== "sans_adresse" ? <DropdownMenuItem className={item} onSelect={() => void send.run({ id }, ready(`Facture envoyée à ${name}.`))}><SendIcon />{d.sentAt ? "Renvoyer la facture" : "Envoyer la facture"}</DropdownMenuItem> : null}
                      {d.link ? <DropdownMenuItem className={item} onSelect={copyLink}><LinkIcon />Copier le lien du client</DropdownMenuItem> : null}
                      {i.status === "payee" ? <DropdownMenuItem className={item} onSelect={() => setAsking("impayer")}><UndoIcon />{refund ? "Remboursement saisi par erreur" : "Paiement saisi par erreur"}</DropdownMenuItem> : null}
                      {d.creditableCents > 0 ? <DropdownMenuItem className={item} onSelect={() => setAsking("avoir")}><FileMinusIcon />Établir un avoir</DropdownMenuItem> : null}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {i.status === "prevue" ? <Button onClick={() => setAsking("emettre")}><SendIcon data-icon="inline-start" />Émettre la facture</Button>
              : i.status === "payee" ? mailIt
              : (
                <>
                  {refund ? mailIt : d.mail !== "sans_adresse" && !settled ? <ActionButton variant="outline" icon={BellIcon} pending={remind.pending} onClick={() => void remind.run({ id }, ready(`Relance envoyée à ${name}.`))}>Relancer</ActionButton> : null}
                  {deducted ? null : pay}
                </>
              )}
            </>
          )
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-3xl font-semibold tracking-tight"><Money cents={i.amountCents} /> <span className="text-sm font-normal tracking-normal text-muted-foreground">{i.vatMode === "assujetti" ? "TTC" : "sans TVA"}</span></p>{d.owedCents !== i.amountCents && i.status === "emise" ? <p className="text-muted-foreground">Reste {formatCents(d.owedCents)} après avoir</p> : null}</div>
          <StatusBadge {...invoiceLabel(i, today)} />
        </div>
        <Unsent message={d.unsent} link={d.link} client={d.client} mail={d.mail} waiting={i.status === "emise"} what={refund ? "votre avoir" : "votre facture"} />
        {i.status === "prevue" ? <Alert><AlertTitle>Pas encore émise</AlertTitle><AlertDescription>Elle partira toute seule le {longDay(i.issueOn)}. Vous pouvez aussi l&apos;émettre maintenant.</AlertDescription></Alert> : null}
        {refund && (deducted || i.status === "annulee") && d.ref ? <Alert><AlertTitle>Rien à rembourser</AlertTitle><AlertDescription>Cet avoir {i.status === "annulee" ? "annule" : "est déduit de"} la facture {d.ref.number}, pas encore payée.</AlertDescription></Alert> : null}
        {i.status === "annulee" && !refund ? <Alert><AlertTitle>Facture annulée</AlertTitle><AlertDescription>{i.number ? "Un avoir l'annule : il n'y a plus rien à régler." : "Elle n'a jamais été émise."}</AlertDescription></Alert> : null}
        <Facts
          items={[
            { label: "Objet", value: i.label },
            { label: "Émise le", value: i.status === "prevue" || !i.number ? undefined : shortDay(i.issueOn, today) },
            { label: "À régler avant le", value: refund ? undefined : i.status === "emise" ? ( <span className={late ? "text-tone-copper" : undefined}>{shortDay(i.dueOn, today)}, {relativeDay(i.dueOn, today)}</span>) : i.status === "prevue" ? shortDay(i.dueOn, today) : undefined },
            { label: "Montant HT", value: i.vatMode === "assujetti" ? <Money cents={toHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp })} /> : undefined },
            { label: "TVA", value: i.vatMode === "assujetti" ? <Money cents={i.amountCents - toHt(i.amountCents, { mode: i.vatMode, rateBp: i.vatRateBp })} /> : "Non applicable" },
            { label: refund ? "Remboursé le" : "Payée le", value: i.paidOn ? `${capital(shortDay(i.paidOn, today))}${i.paidBy ? `, ${PAY_METHODS[i.paidBy].toLowerCase()}` : ""}` : undefined },
            { label: "Envoyée", value: d.sentAt ? momentLabel(d.sentAt, today) : undefined },
            { label: "Dernière relance", value: i.remindedAt ? momentLabel(i.remindedAt, today) : undefined },
            { label: "Corrige la facture", value: d.ref ? <button type="button" className={link} onClick={() => onOpen(d.ref!._id)}>{d.ref.number}</button> : undefined },
            { label: d.credits.length > 1 ? "Avoirs" : "Avoir", value: d.credits.length ? <span className="flex flex-col items-end gap-1">{d.credits.map((c) => <button key={c._id} type="button" className={link} onClick={() => onOpen(c._id)}>{c.number ?? "À venir"}, {formatCents(c.amountCents)}</button>)}</span> : undefined },
            { label: "Événement", value: d.event ? <Link href={`/evenements/${d.event._id}`} className={link}>{d.event.name}</Link> : undefined },
            { label: "Devis", value: d.quote ? <Link href={`/devis?fiche=${d.quote._id}`} className={link}>{d.quote.number}</Link> : undefined },
          ]}
        />
        {i.status === "annulee" && !i.number ? null : <div><PdfButton kind="facture" data={factureData(i, { company: d.company, client: d.client, quoteNumber: d.quote?.number, event: { name: d.event?.name ?? "", date: d.event?.date ?? i.issueOn }, ref: d.ref })}>{i.number ? "Télécharger le PDF" : "Aperçu en PDF"}</PdfButton></div>}
      </Panel>
      {asking === "payer" ? <Pay d={d} onClose={() => setAsking(null)} /> : null}
      {asking === "avoir" ? <Credit d={d} onClose={() => setAsking(null)} onOpen={onOpen} /> : null}
      <Confirm open={asking === "emettre"} onOpenChange={(o) => !o && setAsking(null)} title={`Émettre cette facture de ${formatCents(i.amountCents)} ?`} text={d.mail === "email" ? `Elle reçoit son numéro définitif et part par e-mail à ${name}.` : "Elle reçoit son numéro définitif. Il restera à la transmettre au client."} confirm={d.mail === "email" ? "Émettre et envoyer" : "Émettre"} onConfirm={() => void issue.run({ id, send: true }, d.mail === "email" ? `Facture envoyée à ${name}.` : "Facture émise. Il reste à transmettre le message.")}>
        <p className="text-muted-foreground">Une facture émise ne change plus. Une erreur se corrige par un avoir.</p>
      </Confirm>
      <Confirm open={asking === "impayer"} onOpenChange={(o) => !o && setAsking(null)} title={refund ? "Effacer ce remboursement ?" : "Effacer ce paiement ?"} text={refund ? "L'avoir redevient à rembourser." : "La facture redevient à régler. Son numéro et son contenu ne changent pas."} confirm={refund ? "Effacer le remboursement" : "Effacer le paiement"} onConfirm={() => void unpay.run({ id }, refund ? "Remboursement effacé." : "Paiement effacé.")} />
    </>
  );
}

function Pay({ d, onClose }: { d: Data; onClose: () => void }) {
  const ids = useId();
  const today = useToday();
  const save = useSave(api.invoices.pay);
  const [on, setOn] = useState(today);
  const [by, setBy] = useState<PayMethod>("virement");
  const refund = d.invoice.kind === "avoir";
  const bad = !isDay(on) || on > today;
  const submit = async () => {
    if (!bad && (await save.run({ id: d.invoice._id, on, by }, refund ? "Remboursement enregistré." : "Paiement enregistré.")) !== undefined) onClose();
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title={refund ? "Enregistrer le remboursement" : "Enregistrer le paiement"} description={d.invoice.label} submit={refund ? "Marquer remboursé" : "Marquer payée"} pending={save.pending}>
      <p className="text-3xl font-semibold tracking-tight"><Money cents={Math.abs(d.owedCents)} /></p>
      <FieldGroup>
        <Field data-invalid={bad}><FieldLabel htmlFor={`${ids}-d`}>{refund ? "Remboursé le" : "Reçu le"}</FieldLabel><DayInput id={`${ids}-d`} day={on} onDay={setOn} max={today} aria-invalid={bad} />{bad ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}</Field>
        <Field><FieldLabel htmlFor={`${ids}-m`}>Moyen de paiement</FieldLabel><Pick id={`${ids}-m`} value={by} onChange={setBy} options={METHODS} /></Field>
      </FieldGroup>
    </FormPanel>
  );
}

/** Avoir total ou partiel. `redo` : une nouvelle facture, correcte, est préparée à la suite. */
function Credit({ d, onClose, onOpen }: { d: Data; onClose: () => void; onOpen: (id: string) => void }) {
  const ids = useId();
  const save = useSave(api.invoices.credit);
  const max = d.creditableCents;
  const [part, setPart] = useState<"tout" | "partie">("tout");
  const [cents, setCents] = useState<number | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [redo, setRedo] = useState<"non" | "oui">("non");
  const [tried, setTried] = useState(false);
  const amount = part === "tout" ? max : (cents ?? 0);
  const bad = amount <= 0 || amount > max;
  const submit = async () => {
    setTried(true);
    if (bad) return;
    const id = await save.run({ id: d.invoice._id, cents: amount, reason: reason.trim() || undefined, redo: part === "tout" && redo === "oui" }, `Avoir de ${formatCents(amount)} établi.`);
    if (!id) return;
    onClose();
    onOpen(id);
  };
  return (
    <FormPanel open onClose={onClose} onSubmit={() => void submit()} title="Établir un avoir" description={`Il corrige la facture ${d.invoice.number}, qui reste inchangée.`} submit={bad ? "Établir l'avoir" : `Établir l'avoir de ${formatCents(amount)}`} pending={save.pending}>
      <FieldGroup>
        <Field><FieldLabel asChild><span>Montant</span></FieldLabel><Choice label="Montant de l'avoir" value={part} onChange={setPart} options={[{ value: "tout", label: `Toute la facture, ${formatCents(max)}` }, { value: "partie", label: "Une partie" }]} /></Field>
        {part === "partie" ? <Field data-invalid={tried && bad}><FieldLabel htmlFor={`${ids}-c`}>Montant TTC à déduire</FieldLabel><MoneyInput id={`${ids}-c`} cents={cents} onCents={setCents} className="w-44" aria-invalid={tried && bad} />{tried && bad ? <FieldError>Indiquez un montant entre 1 centime et {formatCents(max)}.</FieldError> : null}</Field> : (
          <Field><FieldLabel asChild><span>Ensuite</span></FieldLabel><Choice label="Suite à donner" value={redo} onChange={setRedo} options={[{ value: "non", label: "Rien d'autre" }, { value: "oui", label: "Préparer une nouvelle facture" }]} />{redo === "oui" ? <FieldDescription>{d.invoice.status === "payee" ? "Une facture du même montant est émise tout de suite et reprend le paiement déjà reçu : le client n'a rien à régler." : "Une facture du même montant est préparée. Elle part demain matin, ou dès que vous l'émettez : corrigez d'abord la fiche du client si besoin."}</FieldDescription> : null}</Field>
        )}
        <Field><FieldLabel htmlFor={`${ids}-r`}>Raison, imprimée sur l&apos;avoir</FieldLabel><Input id={`${ids}-r`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Geste commercial" /></Field>
      </FieldGroup>
    </FormPanel>
  );
}
