"use client";

import { useRef, useState } from "react";
import { LockIcon, PlusIcon, ScaleIcon, Trash2Icon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { SettingsDoc } from "@convex/model/settings";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, Confirm, Panel, Section } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { FormPanel } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { dayInParis, longDay } from "@shared/dates";
import { CLAUSE_VARS, clauseProblem } from "@shared/identity";
import { fillClause } from "@shared/quotes";

type Clause = SettingsDoc["clauses"][number];
const fill = (body: string, s: SettingsDoc): string => fillClause(body, { balanceDays: s.balanceDays, cautionCents: s.cautionCents, capacity: s.capacity, extraHourCents: s.extraHourCents });

export function Contract({ s }: { s: SettingsDoc }) {
  const at = useAddress();
  const review = useSave(api.settings.reviewContract);
  const restore = useSave(api.settings.resetClauses);
  const [asking, setAsking] = useState(false);
  const key = at.get("article");
  const close = () => at.replace({ article: null });
  const clause = s.clauses.find((c) => c.key === key);
  return (
    <>
      <Alert role="note" variant={s.contractReviewedAt ? "default" : "warning"}>
        <ScaleIcon />
        <AlertTitle>{s.contractReviewedAt ? `Relu le ${longDay(dayInParis(s.contractReviewedAt))}` : "À relire avant votre premier devis"}</AlertTitle>
        <AlertDescription>
          <p>Ce modèle est un point de départ. Faites-le vérifier par un avocat ou un juriste : il engage votre entreprise.</p>
          {s.contractReviewedAt ? null : <ActionButton className="mt-2" pending={review.pending} onClick={() => void review.run({}, "C'est noté : contrat relu.")}>J&apos;ai relu le contrat</ActionButton>}
        </AlertDescription>
      </Alert>
      <Section title="Articles du contrat" description="Le client les lit et les signe avec le devis. Un devis déjà envoyé garde son texte." action={<Button variant="outline" onClick={() => at.push({ article: "nouveau" })}><PlusIcon data-icon="inline-start" />Ajouter un article</Button>} flush>
        <ol className="divide-y border-t">
          {s.clauses.map((c, n) => (
            <li key={c.key}>
              <button type="button" onClick={() => at.push({ article: c.key })} className="flex w-full flex-col gap-1 px-5 py-4 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                <span className="flex flex-wrap items-center gap-2 font-medium">{n + 1}. {c.title}{c.fixed ? <Badge variant="neutral"><LockIcon data-icon="inline-start" />Protégé</Badge> : null}</span>
                <span className="text-pretty text-muted-foreground">{fill(c.body, s)}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex justify-end border-t px-5 py-3"><ActionButton variant="ghost" pending={restore.pending} onClick={() => setAsking(true)}>Revenir au texte d&apos;origine</ActionButton></div>
      </Section>
      {clause?.fixed ? (
        <Panel open onClose={close} title={clause.title} description="Cet article reprend une règle que la loi impose ou qui protège la signature. Il ne se modifie pas ici.">
          <p className="leading-relaxed">{fill(clause.body, s)}</p>
        </Panel>
      ) : clause || key === "nouveau" ? <ClauseForm key={key} s={s} clause={clause} onClose={close} /> : null}
      <Confirm open={asking} onOpenChange={setAsking} title="Revenir au texte d'origine ?" text="Vos articles modifiés ou ajoutés seront remplacés par ceux du modèle. Les devis déjà envoyés ne changent pas." confirm="Remplacer le texte" danger onConfirm={() => void restore.run({}, "Texte d'origine rétabli.")} />
    </>
  );
}

function ClauseForm({ s, clause, onClose }: { s: SettingsDoc; clause: Clause | undefined; onClose: () => void }) {
  const [title, setTitle] = useState(clause?.title ?? "");
  const [body, setBody] = useState(clause?.body ?? "");
  const [tried, setTried] = useState(false);
  const save = useSave(api.settings.saveClauses);
  const area = useRef<HTMLTextAreaElement>(null);
  const noTitle = tried && !title.trim();
  const problem = clauseProblem(body) ?? (tried && !body.trim() ? "Écrivez le texte de l'article." : null);
  const submit = async () => {
    setTried(true);
    if (!title.trim() || !body.trim() || clauseProblem(body)) return;
    const next: Clause = { key: clause?.key ?? `article-${Date.now().toString(36)}`, title, body, fixed: false };
    const clauses = clause ? s.clauses.map((c) => (c.key === clause.key ? next : c)) : [...s.clauses, next];
    if ((await save.run({ clauses }, clause ? "Article modifié." : "Article ajouté à la fin du contrat.")) !== undefined) onClose();
  };
  const insert = (name: string) => {
    const el = area.current;
    const [from, to] = [el?.selectionStart ?? body.length, el?.selectionEnd ?? body.length];
    const word = `{{${name}}}`;
    setBody(body.slice(0, from) + word + body.slice(to));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + word.length, from + word.length); });
  };
  const remove = async () => {
    if ((await save.run({ clauses: s.clauses.filter((c) => c.key !== clause?.key) }, "Article retiré.")) !== undefined) onClose();
  };
  return (
    <FormPanel open wide onClose={onClose} onSubmit={() => void submit()} title={clause ? "Modifier l'article" : "Nouvel article"} submit="Enregistrer" pending={save.pending} aside={clause ? <ActionButton variant="ghost" icon={Trash2Icon} disabled={save.pending} className="mr-auto" onClick={() => void remove()}>Retirer</ActionButton> : undefined}>
      <FieldGroup>
        <Field data-invalid={noTitle || undefined}>
          <FieldLabel htmlFor="art-titre">Titre</FieldLabel>
          <Input id="art-titre" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-invalid={noTitle || undefined} />
          {noTitle ? <FieldError>Donnez un titre à l&apos;article.</FieldError> : null}
        </Field>
        <Field data-invalid={!!problem || undefined}>
          <FieldLabel htmlFor="art-texte">Texte</FieldLabel>
          <Textarea id="art-texte" ref={area} rows={9} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!problem || undefined} />
          {problem ? <FieldError>{problem}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel asChild><span>Insérer une valeur automatique</span></FieldLabel>
          <FieldDescription>Le hub la remplace par le bon chiffre dans chaque contrat. Dans le texte, elle apparaît entre accolades.</FieldDescription>
          <div className="flex flex-wrap gap-2">
            {CLAUSE_VARS.map((x) => <Button key={x.name} type="button" variant="outline" className="h-auto min-h-10 max-w-full py-1.5 whitespace-normal" onClick={() => insert(x.name)}>{x.label}<span className="text-muted-foreground">{fill(`{{${x.name}}}`, s)}</span></Button>)}
          </div>
        </Field>
        {body.trim() && !clauseProblem(body) ? (
          <Field>
            <FieldLabel asChild><span>Ce que le client lira</span></FieldLabel>
            <p className="border-l-2 pl-4 leading-relaxed whitespace-pre-line">{fill(body, s)}</p>
          </Field>
        ) : null}
      </FieldGroup>
    </FormPanel>
  );
}
