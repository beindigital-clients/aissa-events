"use client";

/** Après la signature : une chose à faire en haut, puis le reste du dossier. */
import { Fragment, useId, useState, type ReactNode } from "react";
import Image from "next/image";
import { useConvex } from "convex/react";
import { CheckIcon, MinusIcon, PlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { SignedView } from "@convex/portal";
import { CopyButton, FileButton, Money, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PdfButton } from "@/features/documents/download";
import { useToday } from "@/lib/today";
import { useUpload } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { includesText } from "@shared/catalog";
import { dayInParis, longDay, shortDay, type Day } from "@shared/dates";
import { DECOR_STYLES, INVOICE_KIND } from "@shared/labels";
import { formatCents } from "@shared/money";
import { Ask, ContactLinks, RefuseDialog } from "./ask";
import { GestureNote, UploadError, useGesture, usePortal } from "./gesture";
import { amendmentDoc, announced, guestsAnswered, hour, ibanText, invoiceDoc, isOver, payLabel, quoteDoc, steps, toPay, type Amendment, type Inventory, type Invoice, type Step } from "./model";
import { STYLES } from "./photos";
import { BigButton, Block, Done, Prices, Row, Rows, SignForm } from "./parts";

type Part = { v: SignedView; main?: boolean };

export function SignedSpace({ v, justSigned }: { v: SignedView; justSigned: boolean }) {
  const today = useToday();
  const { event: e, contact } = v;
  const todo = steps(v, today);
  const over = isOver(v, today);
  const cancelled = e.status === "annule";
  const [first, ...rest] = todo;
  const at = (s: Step, main: boolean): ReactNode => {
    const exit = v.inventories.find((i) => i.phase === s);
    if (s === "modification") return v.amendment ? <AmendmentBlock v={v} a={v.amendment} main={main} /> : null;
    if (s === "payer") return <PayBlock v={v} invoice={toPay(v)!} main={main} today={today} justSigned={justSigned} />;
    if (s === "invites") return <GuestsBlock v={v} main={main} />;
    if (s === "style") return <StyleBlock v={v} main={main} />;
    if (s === "assurance") return <InsuranceBlock v={v} main={main} />;
    return exit ? <InventoryBlock key={exit.hash} v={v} i={exit} main={main} /> : null;
  };
  /** Ce qui est déjà répondu reste modifiable plus bas. */
  const settled = cancelled || over ? [] : ([...(v.amendment || guestsAnswered(v) ? ["invites"] : []), ...(e.hasDecor && e.choices.style ? ["style"] : []), ...(e.insurance?.status === "deposee" || e.insurance?.status === "verifiee" ? ["assurance"] : [])] as Step[]);

  return (
    <div className="grid gap-5 @xl:gap-6 @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:grid-rows-[auto_1fr] @4xl:items-start">
      <div className="flex min-w-0 flex-col gap-5 @xl:gap-6">
        {cancelled ? (
          <Block main title="Cet événement est annulé.">
            <p className="max-w-prose text-muted-foreground">Vos documents restent disponibles ici. Pour toute question, écrivez à {contact.ownerName}.</p>
          </Block>
        ) : first ? (
          at(first, true)
        ) : over ? (
          <Block main title="Merci de votre confiance.">
            <p className="max-w-prose text-base leading-relaxed">Nous avons été heureux de vous accompagner. {e.caution?.status === "recue" ? "Votre caution vous est rendue après l'état des lieux de sortie." : "Vos documents restent disponibles ici."}</p>
          </Block>
        ) : (
          <Block main title={justSigned ? "Merci, votre réservation est signée." : "Tout est prêt de votre côté."}>
            <p className="max-w-prose text-base leading-relaxed">{contact.ownerName} s&apos;occupe de la suite et vous écrit dès qu&apos;un point demande votre avis.</p>
          </Block>
        )}
        {rest.length ? <p className="px-1 text-muted-foreground">{rest.length > 1 ? `Ensuite, ${rest.length} autres points attendent votre réponse.` : "Ensuite, un autre point attend votre réponse."}</p> : null}
        {rest.map((s) => <Fragment key={s}>{at(s, false)}</Fragment>)}
        {settled.map((s) => <Fragment key={s}>{at(s, false)}</Fragment>)}
      </div>

      <aside aria-label="Paiements et documents" className="flex min-w-0 flex-col gap-5 @xl:gap-6 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
        <Payments v={v} today={today} />
        <Documents v={v} />
      </aside>

      <div className="flex min-w-0 flex-col gap-5 @xl:gap-6">
        {!cancelled && !over && e.run.length ? <Programme v={v} /> : null}
        <Block title={v.accepted.length ? "Vos prestations, modifications comprises" : "Vos prestations"}>
          <Prices lines={e.lines} discountCents={e.discountCents} totalCents={e.totalCents} vat={{ mode: v.quote.vatMode, rateBp: v.quote.vatRateBp }} />
        </Block>
        {v.inventories.filter((i) => i.signature).map((i) => <SignedInventory key={i.phase} i={i} />)}
        <Ask contact={contact} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ modification

const CHANGE = { ajoute: { label: "Ajouté", tone: "success" }, modifie: { label: "Modifié", tone: "info" }, retire: { label: "Retiré", tone: "neutral" } } as const;

function AmendmentBlock({ v, a, main }: Part & { a: Amendment }) {
  const accept = useGesture();
  const decline = useGesture();
  const [read, setRead] = useState(a.hash);
  const [refusing, setRefusing] = useState(false);
  const { ownerName } = v.contact;
  const blocked = a.stale ? `Votre dossier a changé depuis l'envoi de cette modification. ${ownerName} doit vous en envoyer une nouvelle.` : a.taken ? `Le nouvel horaire vient d'être réservé. Écrivez à ${ownerName} pour en choisir un autre.` : null;
  const effect = a.diffCents === 0 ? "Le montant total ne change pas." : a.newBalanceCents !== undefined ? `La différence ${a.diffCents > 0 ? "s'ajoute au" : "se retire du"} solde, qui passe à ${formatCents(a.newBalanceCents)}.` : a.diffCents > 0 ? "La différence fera l'objet d'une facture à part." : "La différence vous sera remboursée ou déduite.";
  return (
    <Block id="modification" main={main} title="Une modification à accepter">
      {a.note ? <p className="max-w-prose text-base leading-relaxed whitespace-pre-line wrap-anywhere">{a.note}</p> : null}
      <div className="flex flex-col">
        <Rows>
          {a.rows.map((r, i) => (
            <Row key={i} label={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-medium wrap-anywhere">{r.name}</span><StatusBadge {...CHANGE[r.kind]} /></span>} sub={r.includes ? `${r.detail}. ${includesText(r.includes)}` : r.detail}>
              <Money cents={r.diffCents} sign className="font-medium" />
            </Row>
          ))}
          {a.other.map((o) => <Row key={o.label} label={<span className="font-medium">{o.label}</span>} sub={`${o.before} devient ${o.after}`}>{null}</Row>)}
          <Row label="Total actuel"><Money cents={a.beforeCents} /></Row>
        </Rows>
        <div className="flex items-baseline justify-between gap-5 border-t border-foreground pt-4">
          <span className="text-base font-semibold">Nouveau total TTC</span>
          <Money cents={a.afterCents} className="text-2xl font-semibold tracking-tight" />
        </div>
      </div>
      <p className="max-w-prose text-muted-foreground">{effect} Le reste de votre réservation ne change pas.</p>
      {blocked ? (
        <p role="alert" className="rounded-lg bg-tone-amber-soft p-4 text-tone-amber">{blocked}</p>
      ) : read !== a.hash ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-tone-amber-soft p-4 text-tone-amber">
          <p>{ownerName} vient de changer cette modification. Relisez-la avant de répondre.</p>
          <Button variant="outline" className="h-auto min-h-11 py-1.5 whitespace-normal text-foreground" onClick={() => setRead(a.hash)}>J&apos;ai relu, continuer</Button>
        </div>
      ) : (
        <SignForm g={accept} defaultName={v.quote.signature?.name} button="Accepter la modification" onSign={(name) => void accept.run(api.portal.accept, { hash: read, name }, "Modification acceptée.")}>
          <Button variant="outline" className="h-auto min-h-12 py-1.5 whitespace-normal w-full rounded-full px-6 text-base @xl:w-auto" disabled={decline.pending || accept.pending} onClick={() => setRefusing(true)}>Refuser</Button>
        </SignForm>
      )}
      <GestureNote g={decline} />
      <RefuseDialog open={refusing} onOpenChange={setRefusing} title="Refuser cette modification ?" text="Votre devis signé reste valable et rien ne change." confirm="Refuser" onConfirm={(reason) => void decline.run(api.portal.decline, { hash: read, reason }, "Modification refusée. Votre devis signé reste valable.")} />
    </Block>
  );
}

// ------------------------------------------------------------------------------------------------ paiements

function CopyRow({ label, value, copy = value }: { label: string; value: string; copy?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="flex min-w-0 flex-col">
        <span className="text-muted-foreground">{label}</span>
        <span className="tnum font-medium wrap-anywhere">{value}</span>
      </div>
      <CopyButton text={copy} aria-label={`Copier : ${label}`} done={`${label} : copié.`} className="h-11 shrink-0" />
    </div>
  );
}

function PayBlock({ v, invoice: i, main, today, justSigned }: Part & { invoice: Invoice; today: Day; justSigned: boolean }) {
  const late = i.dueOn < today;
  const kind = { acompte: "votre acompte", solde: "votre solde", complement: "votre complément", avoir: "" }[i.kind];
  const { ownerName } = v.contact;
  return (
    <Block id="payer" main={main} title={justSigned ? "Merci, c'est signé. Reste à régler votre acompte." : `Régler ${kind}`}>
      <div className="flex flex-col gap-1">
        <Money cents={i.owedCents} className="text-4xl font-semibold tracking-tight" />
        <p className={late ? "text-tone-copper" : "text-muted-foreground"}>{late ? `Attendu le ${longDay(i.dueOn)}. Si votre paiement est parti, ne tenez pas compte de ce message.` : `À régler avant le ${longDay(i.dueOn)}${i.kind === "acompte" ? ", pour bloquer votre date" : ""}.`}</p>
        {i.owedCents !== i.amountCents ? <p className="text-muted-foreground">Facture de {formatCents(i.amountCents)}, avoir déduit.</p> : null}
      </div>
      {i.company.iban ? (
        <>
          <p className="max-w-prose">Faites un virement depuis votre banque, avec ces informations.</p>
          <Rows className="border-y">
            <CopyRow label="Bénéficiaire" value={i.company.companyName} />
            <CopyRow label="IBAN" value={ibanText(i.company.iban)} copy={i.company.iban.replace(/\s/g, "")} />
            {i.company.bic ? <CopyRow label="BIC" value={i.company.bic} /> : null}
            <CopyRow label="Référence à indiquer" value={i.number ?? v.quote.number} />
          </Rows>
          <p className="max-w-prose text-muted-foreground">{ownerName} confirme votre paiement à sa réception. Pour régler autrement, écrivez-lui.</p>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="max-w-prose">{ownerName} vous indique comment régler. Référence : <span className="tnum font-medium">{i.number}</span>.</p>
          <ContactLinks contact={v.contact} />
        </div>
      )}
      {i.number ? <PdfButton kind="facture" data={invoiceDoc(v, i)} className="h-auto min-h-11 py-1.5 whitespace-normal @xl:self-start">Télécharger la facture</PdfButton> : null}
    </Block>
  );
}

function invoiceWhen(i: Invoice): string {
  if (i.kind === "avoir") return i.status === "payee" ? `Remboursé le ${shortDay(i.paidOn ?? i.dueOn)}` : i.deducted ? `Déduit de la facture ${i.refNumber}` : i.status === "annulee" ? `Annule la facture ${i.refNumber}` : "En votre faveur";
  if (i.status === "payee") return `Payé le ${shortDay(i.paidOn ?? i.dueOn)}`;
  return i.status === "annulee" ? "Rien à régler" : `À régler avant le ${shortDay(i.dueOn)}`;
}

function PayBadge({ i, today }: { i: Invoice; today: Day }) {
  const label = payLabel(i, today);
  return label ? <StatusBadge {...label} /> : null;
}

function Payments({ v, today }: { v: SignedView; today: Day }) {
  const c = v.event.caution;
  const cancelled = v.event.status === "annule";
  const list = v.invoices.filter((i) => i.status !== "annulee").sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  if (!list.length && !c) return null;
  const caution = !c ? "" : c.status === "rendue" ? `Rendue${c.returnedOn ? ` le ${shortDay(c.returnedOn)}` : ""}${c.keptCents > 0 ? `, ${formatCents(c.keptCents)} retenus${c.keptReason ? ` : ${c.keptReason}` : ""}` : ""}` : c.status === "recue" ? `Reçue${c.receivedOn ? ` le ${shortDay(c.receivedOn)}` : ""}, rendue après l'état des lieux de sortie` : "À remettre avant la remise des clés";
  return (
    <Block title="Vos paiements">
      <Rows className="-my-3">
        {list.map((i, n) => (
          <Row key={i.number ?? n} label={<span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-medium">{INVOICE_KIND[i.kind]}</span><PayBadge i={i} today={today} /></span>} sub={invoiceWhen(i)}>
            <Money cents={i.amountCents} className="font-medium" />
          </Row>
        ))}
        {c && !(cancelled && c.status === "attendue") ? <Row label={<span className="font-medium">Caution</span>} sub={caution}><Money cents={c.status === "rendue" ? c.cents - c.keptCents : c.cents} className="font-medium" /></Row> : null}
      </Rows>
    </Block>
  );
}

function Documents({ v }: { v: SignedView }) {
  const sig = v.quote.signature;
  const row = (key: string, name: string, sub: string, button: ReactNode) => (
    <li key={key} className="flex items-center justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium wrap-anywhere">{name}</span>
        <span className="text-muted-foreground">{sub}</span>
      </div>
      {button}
    </li>
  );
  const pdf = "h-auto min-h-11 shrink-0";
  return (
    <Block id="documents" title="Vos documents">
      <ul className="-my-3 flex flex-col divide-y">
        {row("devis", `Devis ${v.quote.number} et contrat`, sig ? `Signés par ${sig.name} le ${shortDay(dayInParis(sig.at))}` : "Signés", <PdfButton kind="devis" data={quoteDoc(v)} className={pdf} aria-label={`PDF du devis ${v.quote.number} et du contrat`}>PDF</PdfButton>)}
        {v.accepted.map((a) => row(a.number, `Modification ${a.number}`, a.signature ? `Acceptée le ${shortDay(dayInParis(a.signature.at))}` : "Acceptée", <PdfButton kind="avenant" data={amendmentDoc(v, a)} className={pdf} aria-label={`PDF de la modification ${a.number}`}>PDF</PdfButton>))}
        {v.invoices.filter((i) => i.number).map((i) => row(i.number!, `${i.kind === "avoir" ? "Avoir" : "Facture"} ${i.number}`, `${i.kind === "avoir" ? "" : `${INVOICE_KIND[i.kind]}, `}${i.status === "annulee" ? "annulée" : formatCents(i.amountCents)}`, <PdfButton kind="facture" data={invoiceDoc(v, i)} className={pdf} aria-label={`PDF : ${i.kind === "avoir" ? "avoir" : "facture"} ${i.number}`}>PDF</PdfButton>))}
      </ul>
    </Block>
  );
}

// ------------------------------------------------------------------------------------------------ préparation

function GuestsBlock({ v, main }: Part) {
  const g = useGesture();
  const id = useId();
  const { event: e, contact } = v;
  const said = announced(v);
  const now = said ?? e.guests;
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(now);
  const n = /^\d{1,4}$/.test(text.trim()) ? Number(text) : NaN;
  const bad = !(n >= 1 && n <= e.maxGuests);
  const step = (d: number) => setDraft(String(Math.min(e.maxGuests, Math.max(1, (Number.isNaN(n) ? now : n) + d))));
  const answered = guestsAnswered(v);
  const limitText = e.venue === "espace" ? `L'Espace Events accueille ${e.maxGuests} personnes au maximum.` : `Indiquez un nombre entre 1 et ${e.maxGuests}.`;

  if (v.amendment)
    return (
      <Block id="invites" title="Combien serez-vous ?" main={main}>
        <p>Votre réservation prévoit {e.guests} invités. Répondez d&apos;abord à la modification pour changer ce nombre.</p>
      </Block>
    );
  return (
    <Block id="invites" title="Combien serez-vous ?" main={main}>
      {said !== undefined ? <Done>Vous avez annoncé {said} invités au lieu de {e.guests}. {contact.ownerName} prépare la modification, que vous pourrez accepter ou refuser ici.</Done> : answered ? <Done>{e.guests} invités, c&apos;est confirmé.</Done> : <p className="max-w-prose text-muted-foreground">Votre devis prévoit {e.guests} invités.{e.guestsDueOn ? ` Le nombre définitif est attendu avant le ${longDay(e.guestsDueOn)}.` : ""}</p>}
      <form noValidate className="flex flex-col gap-4" onSubmit={(x) => { x.preventDefault(); if (!bad) void g.run(api.portal.guests, { guests: n }, n === e.guests ? `${n} invités, c'est confirmé.` : `${n} invités : ${contact.ownerName} reçoit votre réponse.`).then((ok) => ok && setDraft(null)); else document.getElementById(id)?.focus(); }}>
        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor={id}>Nombre d&apos;invités</FieldLabel>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" className="size-12 rounded-full" aria-label="Un invité de moins" disabled={n <= 1} onClick={() => step(-1)} type="button"><MinusIcon /></Button>
            <Input id={id} inputMode="numeric" autoComplete="off" maxLength={4} value={text} onChange={(x) => setDraft(x.target.value)} aria-invalid={bad || undefined} aria-describedby={`${id}-aide`} className="tnum h-12 w-24 bg-card text-center text-2xl! font-semibold" />
            <Button variant="outline" size="icon" className="size-12 rounded-full" aria-label="Un invité de plus" disabled={n >= e.maxGuests} onClick={() => step(1)} type="button"><PlusIcon /></Button>
          </div>
        </div>
        <p id={`${id}-aide`} aria-live="polite" className={cn("max-w-prose", bad ? "text-destructive" : "text-muted-foreground")}>
          {bad ? limitText : n !== e.guests && n !== said ? `${contact.ownerName} ajustera les prestations qui dépendent du nombre d'invités et vous enverra une modification. Le prix ne change pas sans votre accord.` : limitText}
        </p>
        <GestureNote g={g} />
        {!answered || (!bad && n !== now) ? <BigButton type="submit" variant={main ? "default" : "outline"} pending={g.pending} className="@xl:self-start">Confirmer ce nombre</BigButton> : null}
      </form>
    </Block>
  );
}

function StyleBlock({ v, main }: Part) {
  const g = useGesture();
  const id = useId();
  const { choices } = v.event;
  const [style, setStyle] = useState(choices.style ?? "");
  const [note, setNote] = useState(choices.note ?? "");
  const [missing, setMissing] = useState(false);
  const changed = style !== (choices.style ?? "") || note.trim() !== (choices.note ?? "");
  return (
    <Block id="style" title="Votre décoration de table" main={main}>
      {choices.style ? <Done>Vous avez choisi le style {choices.style}.</Done> : <p className="text-muted-foreground">Choisissez l&apos;ambiance qui vous ressemble.</p>}
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setMissing(!style);
          if (style) void g.run(api.portal.style, { style, note }, `Style ${style} enregistré.`);
        }}
      >
        <fieldset className="grid grid-cols-2 gap-x-4 gap-y-5 @xl:grid-cols-4">
          <legend className="sr-only">Style de décoration</legend>
          {DECOR_STYLES.map((s) => (
            <label key={s} className="group flex cursor-pointer flex-col items-center gap-2 rounded-xl text-center">
              <input type="radio" name={`${id}-style`} value={s} checked={style === s} onChange={() => { setStyle(s); setMissing(false); }} className="peer sr-only" />
              <span className="relative block aspect-[4/5] w-full max-w-40 overflow-hidden rounded-t-full rounded-b-md ring-1 ring-border ring-offset-4 ring-offset-card transition-shadow group-hover:ring-control peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring">
                <Image src={STYLES[s].src} alt="" fill sizes="160px" loading={main ? "eager" : "lazy"} className="object-cover" />
                {style === s ? <span className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-primary text-primary-foreground"><CheckIcon aria-hidden className="size-4" /></span> : null}
              </span>
              <span className="font-medium">{s}</span>
              <span className="text-xs text-muted-foreground">{STYLES[s].text}</span>
            </label>
          ))}
        </fieldset>
        {missing ? <p role="alert" className="text-destructive">Choisissez une ambiance.</p> : null}
        {style ? (
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Vos précisions (facultatif)</FieldLabel>
            <Textarea id={`${id}-note`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Couleurs, fleurs, idées à éviter" />
          </Field>
        ) : null}
        <GestureNote g={g} />
        {!choices.style || changed ? <BigButton type="submit" variant={main ? "default" : "outline"} pending={g.pending} className="@xl:self-start">Enregistrer mon choix</BigButton> : null}
      </form>
    </Block>
  );
}

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
/** Certains téléphones n'annoncent pas le type d'un fichier : l'extension le donne, le serveur vérifie le contenu. */
const typed = (f: File): File => {
  const type = f.type || { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[f.name.split(".").pop()?.toLowerCase() ?? ""];
  return type && type !== f.type ? new File([f], f.name, { type }) : f;
};

function InsuranceBlock({ v, main }: Part) {
  const g = useGesture();
  const { token } = usePortal();
  const deposit = useDeposit(token);
  const { status, fileName } = v.event.insurance!;
  const send = (raw: File) => {
    const file = typed(raw);
    void g.attempt(async () => {
      if (!ACCEPT.split(",").includes(file.type)) throw new UploadError("Choisissez une photo ou un PDF.");
      await deposit(file);
    }, "Attestation reçue, merci.");
  };
  return (
    <Block id="assurance" title="Votre attestation d'assurance" main={main}>
      {status === "verifiee" ? (
        <Done>Attestation vérifiée. Rien d&apos;autre à faire.</Done>
      ) : status === "deposee" ? (
        <>
          <Done>Attestation reçue, en cours de vérification.</Done>
          {fileName ? <p className="text-muted-foreground wrap-anywhere">{fileName}</p> : null}
        </>
      ) : (
        <p className="max-w-prose text-muted-foreground">Il s&apos;agit de l&apos;attestation de responsabilité civile, souvent comprise dans votre assurance habitation. Votre assureur vous l&apos;envoie sur simple demande. Elle est nécessaire avant la remise des clés.</p>
      )}
      <GestureNote g={g} />
      {status !== "verifiee" ? (
        <div className="flex flex-col gap-2 @xl:items-start">
          <FileButton accept={ACCEPT} pending={g.pending} onFile={send} variant={main ? "default" : "outline"} className="h-auto min-h-12 py-1.5 whitespace-normal w-full rounded-full px-7 text-base @xl:w-auto">{g.pending ? "Envoi en cours" : status === "deposee" ? "Remplacer le fichier" : "Déposer l'attestation"}</FileButton>
          <p className="text-muted-foreground">Photo ou PDF, 10 Mo au maximum.</p>
        </div>
      ) : null}
    </Block>
  );
}

/** Programme de la journée, sans les noms des intervenants. */
function Programme({ v }: { v: SignedView }) {
  return (
    <Block id="programme" title="Le programme de votre journée">
      <p className="text-muted-foreground">{v.event.runReady ? "Programme définitif." : `Horaires prévus, à affiner avec ${v.contact.ownerName}.`}</p>
      <ol className="flex flex-col">
        {v.event.run.map((s, i) => (
          <li key={i} className="grid grid-cols-[4.5rem_1fr] gap-4 border-l border-border py-2.5 pl-5">
            <span className="tnum text-muted-foreground">{hour(s.time)}</span>
            <span className={cn("relative wrap-anywhere", s.key && "font-medium")}>{s.label}</span>
          </li>
        ))}
      </ol>
    </Block>
  );
}

// ------------------------------------------------------------------------------------------------ états des lieux

const PHASE = { entree: "d'entrée", sortie: "de sortie" } as const;

function Rooms({ i }: { i: Inventory }) {
  const kept = i.phase === "sortie" ? i.rooms.reduce((a, r) => a + (r.costCents ?? 0), 0) : 0;
  return (
    <Rows>
      {i.rooms.map((r) => (
        <div key={r.name} className="flex flex-col gap-2 py-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">{r.name}</span>
              {r.note ? <span className="text-muted-foreground wrap-anywhere">{r.note}{r.costCents ? `, ${formatCents(r.costCents)}` : ""}</span> : null}
            </div>
            <StatusBadge {...(r.state === "ok" ? { label: "Conforme", tone: "success" as const } : { label: "À signaler", tone: "warning" as const })} />
          </div>
          {r.photos.length ? (
            <ul className="flex flex-wrap gap-2">
              {r.photos.map((url, n) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer noopener" className="block rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring">
                    {/* eslint-disable-next-line @next/next/no-img-element -- photo privée, servie par Convex */}
                    <img src={url} alt={`${r.name}, photo ${n + 1}`} loading="lazy" className="size-16 rounded-md object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      {kept > 0 ? <Row strong label="À retenir sur la caution"><Money cents={kept} /></Row> : null}
    </Rows>
  );
}

function InventoryBlock({ v, i, main }: Part & { i: Inventory }) {
  const g = useGesture();
  return (
    <Block id={i.phase} main={main} title={`Signer l'état des lieux ${PHASE[i.phase]}`}>
      <p className="max-w-prose text-muted-foreground">Voici ce qui a été constaté à l&apos;Espace Events. Si vous n&apos;êtes pas d&apos;accord, écrivez à {v.contact.ownerName} avant de signer.</p>
      <Rooms i={i} />
      <SignForm g={g} defaultName={v.quote.signature?.name} agree="J'ai lu cet état des lieux et je suis d'accord." button="Signer l'état des lieux" onSign={(name) => void g.run(api.portal.signInventory, { phase: i.phase, hash: i.hash, name }, "État des lieux signé, merci.")}>
        <Button asChild variant="ghost" className="h-auto min-h-12 py-1.5 whitespace-normal w-full text-base @xl:w-auto"><a href="#question">Je ne suis pas d&apos;accord</a></Button>
      </SignForm>
    </Block>
  );
}

const SignedInventory = ({ i }: { i: Inventory }) => (
  <details className="group rounded-2xl bg-card ring-1 ring-border">
    <summary className="flex min-h-14 items-center justify-between gap-4 rounded-2xl px-5 py-4 outline-none focus-visible:ring-3 focus-visible:ring-ring @xl:px-7">
      <span className="flex flex-col gap-0.5">
        <span className="font-serif text-xl tracking-tight">État des lieux {PHASE[i.phase]}</span>
        <span className="text-muted-foreground">Signé par {i.signature!.name} le {shortDay(dayInParis(i.signature!.at))}</span>
      </span>
      <PlusIcon aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-45" />
    </summary>
    <div className="px-5 pb-4 @xl:px-7"><Rooms i={i} /></div>
  </details>
);

/** Envoi en trois temps : adresse à usage unique, dépôt, puis contrôle et rangement par le serveur. */
function useDeposit(token: string) {
  const convex = useConvex();
  const upload = useUpload(() => convex.mutation(api.portal.uploadUrl, { token }));
  return async (file: File): Promise<void> => {
    let storageId;
    try {
      storageId = await upload(file);
    } catch (e) {
      if (e instanceof Error && /^(Ce|Le) fichier/.test(e.message)) throw new UploadError(e.message);
      throw e;
    }
    await convex.action(api.portal.depositInsurance, { token, storageId, name: file.name });
  };
}
