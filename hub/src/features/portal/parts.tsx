"use client";

/** Pièces de l'espace client : blocs, lignes de prix, signature. */
import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { ActionButton, Money } from "@/components/kit";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { lineTotal } from "@shared/catalog";
import { formatCents, formatQty, vatOf } from "@shared/money";
import { GestureNote, type useGesture } from "./gesture";
import { includesText, type Line } from "./model";

/** Un bloc de la page. `main` : ce qu'il y a à faire maintenant, le seul bloc surligné. */
export function Block({ id, title, children, main, className }: { id?: string; title: ReactNode; children: ReactNode; main?: boolean; className?: string }) {
  const auto = useId();
  return (
    <section id={id} aria-labelledby={auto} className={cn("flex scroll-mt-6 flex-col gap-5 rounded-2xl bg-card p-5 ring-1 ring-border @xl:p-7", main && "shadow-lg ring-gold", className)}>
      <h2 id={auto} tabIndex={-1} data-main={main || undefined} className={cn("font-serif leading-tight font-normal tracking-tight text-balance outline-none", main ? "text-2xl @xl:text-3xl" : "text-xl @xl:text-2xl")}>{title}</h2>
      {children}
    </section>
  );
}

/** Une ligne « intitulé, montant », alignée à droite. */
export const Row = ({ label, sub, children, strong }: { label: ReactNode; sub?: ReactNode; children: ReactNode; strong?: boolean }) => (
  <div className={cn("flex items-baseline justify-between gap-5 py-3", strong && "text-base font-semibold")}>
    <div className="flex min-w-0 flex-col gap-0.5">
      <span>{label}</span>
      {sub ? <span className="font-normal text-muted-foreground">{sub}</span> : null}
    </div>
    <div className="shrink-0 text-right">{children}</div>
  </div>
);
export const Rows = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn("flex flex-col divide-y", className)}>{children}</div>;

/** Les prestations et leur total. */
export function Prices({ lines, discountCents, totalCents, vat }: { lines: Line[]; discountCents: number; totalCents: number; vat: { mode: "assujetti" | "franchise"; rateBp: number } }) {
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col divide-y">
        {lines.map((l, i) => (
          <li key={i} className="flex flex-col gap-1 py-4 first:pt-0">
            <div className="flex items-baseline justify-between gap-5 font-medium">
              <span className="min-w-0 wrap-anywhere">{l.name}</span>
              <Money cents={lineTotal(l)} />
            </div>
            <div className="flex max-w-prose flex-col gap-1 text-muted-foreground">
              {l.description ? <span className="whitespace-pre-line wrap-anywhere">{l.description}</span> : null}
              {l.includes.length ? <span>Comprend : {includesText(l)}.</span> : null}
              {l.qty !== 1 ? <span className="tnum">{formatQty(l.qty)} × {formatCents(l.priceCents)}{l.unit && l.unit !== "forfait" ? `, par ${l.unit}` : ""}</span> : null}
            </div>
          </li>
        ))}
      </ul>
      {discountCents > 0 ? (
        <div className="border-t">
          <Row label="Remise"><Money cents={-discountCents} className="font-medium text-tone-green" /></Row>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between gap-5 border-t border-foreground pt-4">
        <div className="flex flex-col">
          <span className="text-base font-semibold">Total TTC</span>
          <span className="text-muted-foreground">{vat.mode === "franchise" ? "TVA non applicable, article 293 B du CGI" : `dont ${formatCents(vatOf(totalCents, vat))} de TVA à ${formatQty(vat.rateBp / 100)} %`}</span>
        </div>
        <Money cents={totalCents} className="text-2xl font-semibold tracking-tight" />
      </div>
    </div>
  );
}

/** Nom, accord éventuel, bouton. Le bouton reste actif : il dit ce qui manque et y conduit. */
export function SignForm({ g, agree, defaultName = "", button, onSign, children }: { g: ReturnType<typeof useGesture>; agree?: ReactNode; defaultName?: string; button: string; onSign: (name: string) => void; children?: ReactNode }) {
  const id = useId();
  const [name, setName] = useState(defaultName);
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const noName = (name.match(/\p{L}/gu) ?? []).length < 2;
  const noAgree = !!agree && !agreed;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (noName || noAgree) document.getElementById(noName ? `${id}-nom` : `${id}-accord`)?.focus();
    else onSign(name.trim());
  };
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <Field data-invalid={(tried && noName) || undefined}>
        <FieldLabel htmlFor={`${id}-nom`}>Votre prénom et votre nom</FieldLabel>
        <Input id={`${id}-nom`} name="name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={(tried && noName) || undefined} aria-describedby={tried && noName ? `${id}-nom-e` : undefined} className="h-12 bg-card" />
        {tried && noName ? <FieldError id={`${id}-nom-e`}>Indiquez votre prénom et votre nom.</FieldError> : null}
      </Field>
      {agree ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-accord`} className="flex min-h-11 items-start gap-3 py-2">
            <Checkbox id={`${id}-accord`} checked={agreed} onCheckedChange={(c) => setAgreed(c === true)} aria-invalid={(tried && noAgree) || undefined} aria-describedby={tried && noAgree ? `${id}-accord-e` : undefined} className="mt-0.5 size-5" />
            <span>{agree}</span>
          </label>
          {tried && noAgree ? <FieldError id={`${id}-accord-e`}>Cochez cette case pour donner votre accord.</FieldError> : null}
        </div>
      ) : null}
      <GestureNote g={g} />
      <div className="flex flex-wrap gap-3">
        <BigButton type="submit" pending={g.pending}>{button}</BigButton>
        {children}
      </div>
    </form>
  );
}

/** Bouton de l'espace client : pleine largeur et haut sur un téléphone. */
export const BigButton = ({ className, ...props }: ComponentProps<typeof ActionButton>) => <ActionButton {...props} className={cn("h-auto min-h-12 py-1.5 w-full rounded-full px-7 text-base whitespace-normal @xl:w-auto", className)} />;
export const Done = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2.5 text-tone-green">
    <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
    <span>{children}</span>
  </p>
);
