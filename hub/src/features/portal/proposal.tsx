"use client";

/** Avant la signature : lire le devis et le contrat, puis signer les deux en une fois. */
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@convex/_generated/api";
import type { PortalView } from "@convex/portal";
import { Money } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { PdfButton } from "@/features/documents/download";
import { useToday } from "@/lib/today";
import { addDays, longDay } from "@shared/dates";
import { formatCents, share } from "@shared/money";
import { Ask, RefuseDialog } from "./ask";
import { GestureNote, useGesture } from "./gesture";
import { quoteDoc } from "./model";
import { BigButton, Block, Prices, Row, Rows, SignForm } from "./parts";

const jump = (id: string) => {
  const el = document.getElementById(id);
  el?.scrollIntoView();
  el?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
};

export function Proposal({ v }: { v: PortalView }) {
  const { quote: q, contact } = v;
  const today = useToday();
  const sign = useGesture();
  const refuse = useGesture();
  /** L'empreinte du texte que la personne a sous les yeux depuis l'ouverture : si le devis change, elle doit le relire. */
  const [read, setRead] = useState(q.hash);
  const [refusing, setRefusing] = useState(false);
  const changed = read !== q.hash;
  const expired = q.validUntil < today || q.eventDate < today;
  const open = q.status === "envoye" && !expired && !v.taken;
  const deposit = share(q.totalCents, q.depositPct);
  const rest = q.totalCents - deposit;
  const balanceOn = addDays(q.eventDate, -q.balanceDays);

  if (q.status === "refuse" || q.status === "annule")
    return (
      <Column>
        <Block main title={q.status === "refuse" ? "Vous n'avez pas donné suite à cette proposition." : "Cette proposition n'est plus d'actualité."}>
          <p className="max-w-prose text-muted-foreground">{q.status === "refuse" ? `C'est bien noté, et la date est libérée. Si vous changez d'avis, écrivez à ${contact.ownerName} : une nouvelle proposition est possible.` : `${contact.ownerName} l'a retirée. Écrivez-lui si vous attendiez une nouvelle version.`}</p>
        </Block>
        <Ask contact={contact} title={`Écrire à ${contact.ownerName}`} />
      </Column>
    );

  return (
    <>
    <div className="grid gap-5 @xl:gap-6 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:items-start">
      <Column>
        {open ? (
          <Block main title="Votre proposition est prête à signer.">
            {q.message ? <p className="max-w-prose text-base leading-relaxed whitespace-pre-line wrap-anywhere">{q.message}</p> : null}
            <p className="max-w-prose text-muted-foreground">Lisez le devis et le contrat, puis signez les deux en une fois, en bas de la page. Cette proposition est valable jusqu&apos;au {longDay(q.validUntil)}.</p>
            <div className="flex flex-wrap items-center gap-3">
              <BigButton onClick={() => jump("devis")}>Lire le devis</BigButton>
              <Button variant="ghost" className="h-auto min-h-12 py-1.5 whitespace-normal w-full text-base @xl:w-auto" onClick={() => jump("question")}>Poser une question</Button>
            </div>
          </Block>
        ) : v.taken ? (
          <Ask main contact={contact} title="Cette date vient d'être réservée." draft={`Bonjour ${contact.ownerName}, la date du ${longDay(q.eventDate)} n'est plus libre. Quelles autres dates me proposez-vous ?`} />
        ) : (
          <Ask main contact={contact} title={q.eventDate < today ? "La date de cette proposition est passée." : `Cette proposition était valable jusqu'au ${longDay(q.validUntil)}.`} draft={`Bonjour ${contact.ownerName}, pouvez-vous m'envoyer une nouvelle proposition pour l'événement « ${q.eventName} » ?`} />
        )}

        <Block id="devis" title="Votre devis">
          <Prices lines={q.lines} discountCents={q.discountCents} totalCents={q.totalCents} vat={{ mode: q.vatMode, rateBp: q.vatRateBp }} />
          <Rows className="border-t">
            {deposit > 0 ? <Row label={`Acompte de ${q.depositPct} %`} sub="À régler après la signature, pour bloquer la date"><Money cents={deposit} className="font-medium" /></Row> : null}
            {rest > 0 ? <Row label="Solde" sub={balanceOn > today ? `À régler avant le ${longDay(balanceOn)}` : "À régler avant l'événement"}><Money cents={rest} className="font-medium" /></Row> : null}
            {q.cautionCents > 0 ? <Row label="Caution" sub="Remise avant l'événement, puis rendue après l'état des lieux"><Money cents={q.cautionCents} className="font-medium" /></Row> : null}
            <Row label="Devis" sub={`Valable jusqu'au ${longDay(q.validUntil)}`}><span className="tnum">{q.number}</span></Row>
          </Rows>
        </Block>

        <Block id="contrat" title="Votre contrat">
          <ol className="flex max-w-prose flex-col gap-5">
            {q.clauses.map((c, i) => (
              <li key={i} className="flex flex-col gap-1">
                <h3 className="text-base font-semibold"><span className="tnum text-muted-foreground">{i + 1}.</span> {c.title}</h3>
                <p className="leading-relaxed whitespace-pre-line wrap-anywhere">{c.body}</p>
              </li>
            ))}
          </ol>
          <p className="max-w-prose text-muted-foreground">Entre {q.company.companyName}{q.company.siret ? `, SIRET ${q.company.siret}` : ""}, et {v.client.name.replace(/\.$/, "")}.</p>
          <PdfButton kind="devis" data={quoteDoc(v)} className="h-auto min-h-11 py-1.5 whitespace-normal @xl:self-start">Télécharger le devis et le contrat</PdfButton>
        </Block>

        {open ? (
          <Block id="signature" title="Signer">
            {changed ? (
              <div role="alert" className="flex flex-col items-start gap-4 rounded-lg bg-tone-amber-soft p-4 text-tone-amber">
                <p>{contact.ownerName} vient de modifier cette proposition. Le devis et le contrat affichés sont à jour : relisez-les avant de signer.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="h-auto min-h-11 py-1.5 whitespace-normal text-foreground" onClick={() => jump("devis")}>Relire le devis</Button>
                  <Button variant="outline" className="h-auto min-h-11 py-1.5 whitespace-normal text-foreground" onClick={() => { setRead(q.hash); sign.clearError(); }}>J&apos;ai relu, continuer</Button>
                </div>
              </div>
            ) : (
              <>
                <p className="max-w-prose text-muted-foreground">{q.eventName}, {longDay(q.eventDate)}, pour {formatCents(q.totalCents)} TTC.</p>
                <SignForm key={read} g={sign} button="Signer le devis et le contrat" agree="J'ai lu le devis et le contrat, et je les accepte." onSign={(name) => void sign.run(api.portal.sign, { hash: read, name, agreed: true }, "Merci, votre signature est enregistrée.")} />
                <p className="max-w-prose text-muted-foreground">La date, l&apos;heure, l&apos;adresse de votre connexion et le type de votre appareil sont enregistrés avec votre signature, comme preuve de votre accord.</p>
              </>
            )}
          </Block>
        ) : null}

        {open || expired ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <GestureNote g={refuse} />
            <Button variant="link" className="h-auto min-h-11 whitespace-normal text-muted-foreground underline" disabled={refuse.pending} onClick={() => setRefusing(true)}>Ne pas donner suite à cette proposition</Button>
          </div>
        ) : null}
        {open ? <Ask contact={contact} /> : null}
        <RefuseDialog open={refusing} onOpenChange={setRefusing} title="Ne pas donner suite ?" text="La date sera libérée. Votre réponse est transmise tout de suite." confirm="Confirmer" onConfirm={(reason) => void refuse.run(api.portal.refuse, { reason }, "Votre réponse est transmise.")} />
      </Column>
      <aside aria-label="En résumé" className="sticky top-6 hidden flex-col gap-5 rounded-2xl bg-card p-6 ring-1 ring-border @4xl:flex">
        <Total cents={q.totalCents} />
        {deposit > 0 ? <p className="text-muted-foreground">Acompte à la signature : <span className="whitespace-nowrap text-foreground">{formatCents(deposit)}</span></p> : null}
        {open ? <Button variant="outline" className="h-auto min-h-12 py-1.5 whitespace-normal rounded-full text-base" onClick={() => jump("signature")}>Aller à la signature</Button> : null}
      </aside>
    </div>
    {open ? <SignBar cents={q.totalCents} /> : null}
    </>
  );
}

const Column = ({ children }: { children: ReactNode }) => <div className="flex min-w-0 flex-col gap-5 @xl:gap-6">{children}</div>;

const Total = ({ cents }: { cents: number }) => (
  <div className="flex flex-col">
    <span className="text-muted-foreground">Total TTC</span>
    <Money cents={cents} className="text-xl font-semibold tracking-tight @4xl:text-3xl" />
  </div>
);

/** Sur un téléphone, le chemin vers la signature reste en bas de l'écran pendant la lecture du devis et du contrat. */
function SignBar({ cents }: { cents: number }) {
  const [reading, setReading] = useState(false);
  useEffect(() => {
    const check = () => {
      const top = (id: string) => document.getElementById(id)?.getBoundingClientRect().top ?? 0;
      setReading(top("devis") < window.innerHeight * 0.6 && top("signature") > window.innerHeight * 0.8);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);
  return (
    <div className="sticky bottom-0 z-20 -mx-4 h-0 @xl:-mx-8 @4xl:hidden">
      {reading ? (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Total cents={cents} />
          <Button className="h-auto min-h-12 py-1.5 whitespace-normal rounded-full px-6 text-base" onClick={() => jump("signature")}>Signer</Button>
        </div>
      ) : null}
    </div>
  );
}
