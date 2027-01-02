"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ActionButton, DayInput, Money, MoneyInput, Pick, Section, Stats, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileField, FileLink, FormPanel, useFile } from "@/features/catalog/pieces";
import { PdfButton } from "@/features/documents/download";
import { factureData } from "@/features/documents/types";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { capital, dayInParis, isDay, longDay, shortDay } from "@shared/dates";
import { EXPENSE_CATEGORIES, invoiceLabel, PAY_METHODS } from "@shared/labels";
import { formatCents, rate } from "@shared/money";
import { owed, useInvoiceActions } from "./invoice-actions";
import { Nothing, useDossier, type Dossier } from "./shared";

/** Ce que le client doit encore : factures émises, avoirs déduits, et factures à venir. */
const toReceive = (d: Dossier): number => d.invoices.reduce((a, i) => a + (i.status === "prevue" ? i.amountCents : i.status === "emise" && i.kind !== "avoir" ? owed(d, i._id) : 0), 0);

/** Sans la marge, les coûts ni les dépenses pour l'équipe : il reste les factures du client. */
export function FinancesTab() {
  const { d } = useDossier();
  const b = d.bilan;
  const live = d.invoices.filter((i) => i.status !== "annulee");
  const paid = live.filter((i) => i.status === "payee").reduce((a, i) => a + i.amountCents, 0);
  const received = { label: "Reçu du client", value: <Money cents={paid} />, note: toReceive(d) > 0 ? `${formatCents(toReceive(d))} à recevoir` : live.length ? "Tout est payé" : "Aucune facture" };
  if (!b) return <div className="flex flex-col gap-5"><Stats items={[{ label: "Montant du devis", value: <Money cents={d.event.totalCents} />, note: "TTC" }, received]} /><Invoices /></div>;
  const over = b.realMarginCents - b.plannedMarginCents;
  return (
    <div className="flex flex-col gap-5">
      <Stats
        items={[
          { label: "Vente, hors taxes", value: <Money cents={b.salesHtCents} />, note: `${formatCents(d.event.totalCents)} TTC` },
          received,
          { label: "Marge prévue", value: <Money cents={b.plannedMarginCents} />, note: `${rate(b.plannedMarginCents, b.salesHtCents)} % de la vente` },
          { label: b.waiting ? "Marge estimée" : "Marge réelle", value: <Money cents={b.realMarginCents} />, note: b.waiting ? `${b.waiting} facture${b.waiting > 1 ? "s" : ""} de prestataire attendue${b.waiting > 1 ? "s" : ""}` : over ? `${formatCents(over, { sign: true })} par rapport au prévu` : "Comme prévu" },
        ]}
      />
      <Advice />
      <Invoices />
      <Costs b={b} />
      <Expenses />
      <Review waiting={b.waiting} />
    </div>
  );
}

function Advice() {
  const { d, admin } = useDossier();
  const save = useSave(api.dossier.applyCost);
  const a = d.advice;
  if (!a || !admin) return null;
  return (
    <section aria-label="Coût à corriger" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl bg-accent/60 px-5 py-4">
      <p className="min-w-0 flex-1 basis-72"><span className="block font-medium">{a.vendor} a coûté {formatCents(Math.abs(a.diffCents))} de {a.diffCents > 0 ? "plus" : "moins"} que prévu</span><span className="text-muted-foreground">Dans le catalogue, « {a.item} » est noté à {formatCents(a.nowCents)}. Le coût constaté est de {formatCents(a.realCents)}.</span></p>
      <ActionButton variant="outline" pending={save.pending} onClick={() => void save.run({ itemId: a.itemId as Id<"catalogItems">, costCents: a.realCents }, "Coût mis à jour dans le catalogue.")}>Mettre à jour le catalogue</ActionButton>
    </section>
  );
}

function Invoices() {
  const { d, closed, open } = useDossier();
  const { remind, pending } = useInvoiceActions();
  return (
    <Section title="Factures du client" className="@container" flush>
      {d.invoices.length ? (
        <ul className="divide-y border-t">
          {d.invoices.map((i) => {
            const ref = i.refInvoiceId ? d.invoices.find((x) => x._id === i.refInvoiceId) : null;
            const due = i.status === "emise" && i.kind !== "avoir" && owed(d, i._id) > 0;
            return (
              <li key={i._id} className={cn("grid gap-x-5 gap-y-3 px-5 py-3.5 @min-[40rem]:grid-cols-[minmax(0,1fr)_7rem_auto] @min-[40rem]:items-center", i.status === "annulee" && "text-muted-foreground")}>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><Link href={`/devis?vue=factures&fiche=${i._id}`} className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{i.label}</Link><StatusBadge {...invoiceLabel(i, d.today)} /></p>
                    <p className="text-muted-foreground first-letter:uppercase">{[i.number, i.status === "payee" && i.paidOn ? `${i.kind === "avoir" ? "remboursé" : "payée"} le ${shortDay(i.paidOn, d.today)}${i.paidBy ? `, ${PAY_METHODS[i.paidBy].toLowerCase()}` : ""}` : i.status === "prevue" ? `part le ${shortDay(i.issueOn, d.today)}` : i.status === "emise" && i.kind !== "avoir" ? `à régler avant le ${shortDay(i.dueOn, d.today)}` : null].filter(Boolean).join(", ") || null}</p>
                  </div>
                  <Money cents={i.amountCents} className="font-medium @min-[40rem]:hidden" />
                </div>
                <Money cents={i.amountCents} className="text-right font-medium @max-[40rem]:hidden" />
                <div className="flex flex-wrap items-center gap-2 @min-[40rem]:justify-end">
                  {due && !closed ? <><Button variant="outline" onClick={() => open({ kind: "payer", invoiceId: i._id })}>Marquer payée</Button>{i.dueOn < d.today ? <ActionButton variant="outline" pending={pending} onClick={() => void remind(i._id)}>Relancer</ActionButton> : null}</> : null}
                  {d.quote && i.number ? <PdfButton variant="ghost" kind="facture" data={factureData(i, { company: d.quote.company, client: d.client, quoteNumber: d.quote.number, event: d.event, ref })} aria-label={`Télécharger ${i.label} en PDF`}>PDF</PdfButton> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <Nothing>{d.event.status === "option" ? "L'acompte et le solde se préparent à la signature du devis." : "Aucune facture pour cet événement."}</Nothing>}
    </Section>
  );
}

const Gap = ({ cents, wait }: { cents: number; wait?: boolean }) => wait ? <span className="text-right text-muted-foreground">En attente</span> : cents ? <Money cents={cents} sign className={cn("text-right", cents > 0 ? "text-tone-copper" : "text-tone-green")} /> : <span className="text-right text-muted-foreground">Comme prévu</span>;
function Costs({ b }: { b: NonNullable<Dossier["bilan"]> }) {
  const gap = (r: { plannedCents: number; realCents: number }) => r.realCents - r.plannedCents;
  const grid = "grid grid-cols-3 gap-x-4 gap-y-1 px-5 @min-[40rem]:grid-cols-[minmax(0,1fr)_7rem_7rem_8rem] @min-[40rem]:items-baseline";
  const head = "block text-xs text-muted-foreground @min-[40rem]:sr-only";
  return (
    <Section title="Coûts, hors taxes" className="@container" flush>
      {b.rows.length ? (
        <>
          <div aria-hidden className={cn(grid, "border-t py-2.5 text-xs font-medium text-muted-foreground @max-[40rem]:hidden")}><span>Poste</span><span className="text-right">Prévu</span><span className="text-right">Réel</span><span className="text-right">Écart</span></div>
          <ul className="divide-y border-t">
            {b.rows.map((r) => (
              <li key={r.key} className={cn(grid, "py-3")}>
                <span className="min-w-0 @max-[40rem]:col-span-3"><span className="block font-medium break-words">{r.name}</span><span className="block break-words text-muted-foreground">{r.what}</span></span>
                <span className="@min-[40rem]:text-right"><span className={head}>Prévu</span><Money cents={r.plannedCents} /></span>
                <span className="@min-[40rem]:text-right"><span className={head}>Réel</span>{r.known ? <Money cents={r.realCents} /> : <span className="text-muted-foreground"><Money cents={r.realCents} /></span>}</span>
                <span className="@min-[40rem]:text-right"><span className={head}>Écart</span><Gap cents={gap(r)} wait={!r.known} /></span>
              </li>
            ))}
          </ul>
          <div className={cn(grid, "border-t bg-muted/50 py-3.5 font-medium")}>
            <span className="@max-[40rem]:col-span-3">Total des coûts</span>
            <span className="@min-[40rem]:text-right"><span className={head}>Prévu</span><Money cents={b.plannedCents} /></span>
            <span className="@min-[40rem]:text-right"><span className={head}>Réel</span><Money cents={b.realCents} /></span>
            <span className="@min-[40rem]:text-right"><span className={head}>Écart</span><Gap cents={b.realCents - b.plannedCents} /></span>
          </div>
        </>
      ) : <Nothing>Aucun coût pour cet événement.</Nothing>}
    </Section>
  );
}

type Expense = Dossier["expenses"][number];
function Expenses() {
  const { d, closed } = useDossier();
  const [edit, setEdit] = useState<Expense | "new" | null>(null);
  const frozen = closed || !!d.event.review;
  return (
    <Section title="Dépenses en plus" description="Achats et frais hors commandes : fleurs, essence, réparation." action={frozen ? undefined : <Button variant="outline" onClick={() => setEdit("new")}><PlusIcon data-icon="inline-start" />Ajouter une dépense</Button>} flush>
      {d.expenses.length ? (
        <ul className="divide-y border-t">
          {d.expenses.map((e) => (
            <li key={e._id} className="flex items-center gap-4 px-5 py-3">
              <div className="min-w-0 flex-1"><p className="font-medium break-words">{e.label}</p><p className="text-muted-foreground">{[e.category, e.vendor, shortDay(e.on, d.today)].filter(Boolean).join(", ")}</p>{e.file ? <FileLink file={e.file}>Justificatif</FileLink> : null}</div>
              <Money cents={e.cents} className="font-medium" />
              {frozen ? null : <Button variant="ghost" size="icon" className="size-10" aria-label={`Modifier : ${e.label}`} onClick={() => setEdit(e)}><PencilIcon /></Button>}
            </li>
          ))}
        </ul>
      ) : <Nothing>Aucune dépense ajoutée.</Nothing>}
      {edit ? <ExpensePanel expense={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </Section>
  );
}
function ExpensePanel({ expense: x, onClose }: { expense: Expense | null; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const vendors = useQuery(api.dossier.vendorChoices, {});
  const save = useSave(api.dossier.saveExpense);
  const remove = useSave(api.dossier.removeExpense);
  const file = useFile();
  const [label, setLabel] = useState(x?.label ?? "");
  const [cents, setCents] = useState<number | undefined>(x?.cents);
  const [category, setCategory] = useState<string>(x?.category ?? "Fournitures");
  const [on, setOn] = useState(x?.on ?? d.today);
  const [vendor, setVendor] = useState<string>(x?.vendorId ?? "aucun");
  const [doc, setDoc] = useState<File | null>(null);
  const [tried, setTried] = useState(false);
  const badDay = !isDay(on) || on > d.today;
  const submit = async () => {
    setTried(true);
    if (!label.trim() || !cents || badDay) return;
    const sent = doc ? await file.upload(doc) : null;
    if (doc && !sent) return;
    if ((await save.run({ eventId: d.event._id, id: x?._id, label, category, cents, on, vendorId: vendor === "aucun" ? undefined : (vendor as Id<"vendors">), file: sent ?? undefined }, x ? "Dépense modifiée." : "Dépense ajoutée.")) !== undefined) onClose();
  };
  return (
    <FormPanel
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      title={x ? "Modifier la dépense" : "Nouvelle dépense"}
      submit={x ? "Enregistrer" : "Ajouter"}
      pending={save.pending || file.pending}
      aside={x ? <ActionButton type="button" variant="ghost" className="mr-auto text-destructive" pending={remove.pending} onClick={() => void remove.run({ id: x._id }, "Dépense supprimée.").then((r) => r !== undefined && onClose())}>Supprimer</ActionButton> : undefined}
    >
      <FieldGroup>
        <Field data-invalid={tried && !label.trim()}><FieldLabel htmlFor={`${ids}-l`}>Dépense</FieldLabel><Input id={`${ids}-l`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} placeholder="Bougies et serviettes" aria-invalid={tried && !label.trim()} />{tried && !label.trim() ? <FieldError>Décrivez la dépense.</FieldError> : null}</Field>
        <Field data-invalid={tried && !cents}><FieldLabel htmlFor={`${ids}-c`}>Montant hors taxes</FieldLabel><MoneyInput id={`${ids}-c`} cents={cents} onCents={setCents} className="w-40" aria-invalid={tried && !cents} />{tried && !cents ? <FieldError>Indiquez le montant.</FieldError> : null}</Field>
        <Field data-invalid={tried && badDay}><FieldLabel htmlFor={`${ids}-d`}>Le</FieldLabel><DayInput id={`${ids}-d`} day={on} onDay={setOn} max={d.today} aria-invalid={tried && badDay} />{tried && badDay ? <FieldError>Choisissez un jour déjà passé, ou aujourd&apos;hui.</FieldError> : null}</Field>
        <Field><FieldLabel htmlFor={`${ids}-k`}>Catégorie</FieldLabel><Pick id={`${ids}-k`} value={category} onChange={setCategory} options={[...new Set([...EXPENSE_CATEGORIES, category])]} /></Field>
        <Field><FieldLabel htmlFor={`${ids}-v`}>Prestataire</FieldLabel><Pick id={`${ids}-v`} value={vendor} onChange={setVendor} options={[{ value: "aucun", label: "Aucun" }, ...(vendors ?? []).map((v) => ({ value: v._id as string, label: v.name }))]} /></Field>
        <FileField label="Justificatif" file={doc} current={x?.file} onFile={setDoc} />
      </FieldGroup>
    </FormPanel>
  );
}

/** Le bilan se conclut après l'événement. Il fige les coûts, et se rouvre si besoin. */
function Review({ waiting }: { waiting: number }) {
  const ids = useId();
  const { d, closed, open } = useDossier();
  const close = useSave(api.dossier.closeReview);
  const again = useSave(api.dossier.reopenReview);
  const [note, setNote] = useState("");
  const r = d.event.review;
  if (closed || (d.event.status !== "termine" && !r)) return null;
  const held = d.event.caution.status === "recue";
  const unpaid = d.invoices.filter((i) => i.status === "emise" && i.kind !== "avoir" && owed(d, i._id) > 0);
  const warnings = [
    ...(waiting ? [`${waiting > 1 ? `${waiting} factures de prestataires manquent` : "Une facture de prestataire manque"} : le montant prévu sera retenu.`] : []),
    ...(unpaid.length ? [`Le client doit encore ${formatCents(unpaid.reduce((a, i) => a + owed(d, i._id), 0))}.`] : []),
  ];
  return (
    <Section title="Bilan">
      {r ? (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-60"><p className="font-medium">Conclu le {longDay(dayInParis(r.at))}</p>{r.note ? <p className="mt-1 max-w-prose break-words whitespace-pre-wrap text-muted-foreground">{r.note}</p> : null}</div>
          <ActionButton variant="outline" pending={again.pending} onClick={() => void again.run({ id: d.event._id }, "Bilan rouvert.")}>Rouvrir le bilan</ActionButton>
        </div>
      ) : held ? (
        <div className="flex flex-wrap items-center justify-between gap-4"><p className="min-w-0 flex-1 basis-60 text-muted-foreground">Rendez d&apos;abord la caution : une retenue change la marge.</p><Button onClick={() => open({ kind: "caution_rendre" })}>Rendre la caution</Button></div>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void close.run({ id: d.event._id, note }, "Bilan conclu."); }} className="flex flex-col gap-4">
          {warnings.length ? <ul className="flex flex-col gap-1 rounded-lg bg-tone-amber-soft px-4 py-3 text-tone-amber">{warnings.map((w) => <li key={w}>{capital(w)}</li>)}</ul> : null}
          <Field><FieldLabel htmlFor={`${ids}-n`}>À retenir pour la prochaine fois</FieldLabel><Textarea id={`${ids}-n`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Prévoir une heure de plus pour le ménage" /></Field>
          <ActionButton type="submit" className="self-start" pending={close.pending}>Conclure le bilan</ActionButton>
        </form>
      )}
    </Section>
  );
}
