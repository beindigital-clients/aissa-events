"use client";

import { ChevronDownIcon, LockIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { Draft } from "@convex/quotes";
import { Section } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fillClause } from "@shared/quotes";

export type Clause = Draft["clauses"][number];
type Values = Parameters<typeof fillClause>[1];

/** Les articles tels que les réglages les écrivent, valeurs remplies. */
export const fresh = (templates: readonly Clause[], v: Values): Clause[] => templates.map((c) => ({ ...c, body: fillClause(c.body, v) }));
/** Le délai du solde ou la caution change : les articles que personne n'a réécrits suivent. */
export const refill = (clauses: readonly Clause[], templates: readonly Clause[], from: Values, to: Values): Clause[] =>
  clauses.map((c) => {
    const t = templates.find((x) => x.key === c.key);
    return t && (c.fixed || c.body === fillClause(t.body, from)) ? { ...c, body: fillClause(t.body, to) } : c;
  });

/** Contrat joint au devis. Les articles fixes viennent des réglages et ne se changent pas ici. */
export function ContractSection({ clauses, templates, values, onClauses }: { clauses: Clause[]; templates: Clause[]; values: Values; onClauses: (c: Clause[]) => void }) {
  const origin = fresh(templates, values);
  const gone = origin.filter((t) => !clauses.some((c) => c.key === t.key));
  const patch = (key: string, p: Partial<Clause>) => onClauses(clauses.map((c) => (c.key === key ? { ...c, ...p } : c)));
  return (
    <Section
      title="Contrat" description="Joint au devis et signé avec lui. Vos changements ne valent que pour ce devis." flush
      action={<Button variant="outline" onClick={() => onClauses([...clauses, { key: crypto.randomUUID().slice(0, 13), title: "", body: "", fixed: false }])}><PlusIcon data-icon="inline-start" />Ajouter un article</Button>}
    >
      <ol className="divide-y border-t">
        {clauses.map((c, n) => {
          const o = origin.find((x) => x.key === c.key);
          const changed = !c.fixed && o && (o.body !== c.body || o.title !== c.title);
          const id = `article-${c.key}`;
          return (
            <li key={c.key}>
              <Collapsible defaultOpen={!c.fixed && !c.title && !c.body}>
                <CollapsibleTrigger className="group flex min-h-12 w-full items-center gap-3 px-5 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                  <span className="tnum w-5 shrink-0 text-muted-foreground">{n + 1}</span>
                  <span className="min-w-0 flex-1 font-medium wrap-anywhere">{c.title || "Nouvel article"}</span>
                  {c.fixed ? <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><LockIcon aria-hidden className="size-3.5" />Article fixe</span> : changed ? <span className="shrink-0 text-xs text-tone-blue">Modifié pour ce devis</span> : null}
                  <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
                </CollapsibleTrigger>
                <CollapsibleContent className="px-5 pb-5 sm:pl-13">
                  {c.fixed ? (
                    <p className="max-w-prose whitespace-pre-line text-muted-foreground">{c.body}</p>
                  ) : (
                    <div className="flex flex-col gap-4">
                      <Field><FieldLabel htmlFor={`${id}-t`}>Titre</FieldLabel><Input id={`${id}-t`} autoFocus={!c.title && !c.body} value={c.title} maxLength={120} onChange={(e) => patch(c.key, { title: e.target.value })} /></Field>
                      <Field><FieldLabel htmlFor={`${id}-b`}>Texte</FieldLabel><Textarea id={`${id}-b`} value={c.body} rows={5} maxLength={5000} onChange={(e) => patch(c.key, { body: e.target.value })} /></Field>
                      <div className="flex flex-wrap gap-2">
                        {changed ? <Button variant="outline" onClick={() => patch(c.key, { title: o.title, body: o.body })}><RotateCcwIcon data-icon="inline-start" />Reprendre le texte d&apos;origine</Button> : null}
                        <Button variant="ghost" onClick={() => onClauses(clauses.filter((x) => x.key !== c.key))}><Trash2Icon data-icon="inline-start" />Retirer de ce devis</Button>
                      </div>
                    </div>
                  )}
                </CollapsibleContent>
              </Collapsible>
            </li>
          );
        })}
      </ol>
      {gone.length ? (
        <div className="flex flex-wrap items-center gap-2 border-t px-5 py-4">
          <span className="text-muted-foreground">Retirés de ce devis :</span>
          {gone.map((t) => <Button key={t.key} variant="outline" onClick={() => onClauses(origin.flatMap((x) => clauses.find((c) => c.key === x.key) ?? (x.key === t.key ? [x] : [])).concat(clauses.filter((c) => !origin.some((x) => x.key === c.key))))}><RotateCcwIcon data-icon="inline-start" />Remettre « {t.title} »</Button>)}
        </div>
      ) : null}
    </Section>
  );
}
