"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ConvexError } from "convex/values";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { collectionOf, fullPath, type Field as Def, type Section } from "@convex/model/siteFields";
import { bare, cleanField, docName, getPath, type SiteDoc } from "@convex/model/siteModel";
import { ActionButton, Confirm, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { useSave } from "@/lib/save";
import { fallbackOf, listed, useSite, valueAt } from "./data";
import { SiteField, untouched } from "./fields";

const J = JSON.stringify;
type Entry = { path: string; field: Def };
const SHOWN: Def = { path: "enabled", label: "Partie affichée sur le site", kind: "oui" };

/** Modifier une partie de page ou une fiche, ou écrire une nouvelle fiche (`docId` absent). Rien ne part en ligne d'ici. */
export function DocForm({ docType, docId, sections, title, onClose }: { docType: string; docId: string | null; sections: Section[]; title: string; onClose: () => void }) {
  const site = useSite();
  const id = useId();
  const box = useRef<HTMLFormElement>(null);
  const c = collectionOf(docType);
  const entries: Entry[] = sections.flatMap((s) => [...(s.toggle ? [{ path: `${s.base}.enabled`, field: SHOWN }] : []), ...s.fields.map((field) => ({ path: fullPath(s, field), field }))]);
  // le point de départ ne bouge plus pendant la saisie, même si le site est relu entre-temps
  const [start] = useState(() => {
    const doc = docId ? site.next.get(docId) : undefined;
    const live = docId ? site.live.get(docId) : undefined;
    const mine = new Map(site.drafts.filter((d) => d.docId === docId).map((d) => [d.path, d.before]));
    const shown: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const { path, field } of entries) {
      before[path] = mine.has(path) ? (JSON.parse(mine.get(path)!) as unknown) : getPath(live, path);
      shown[path] = docId ? valueAt(doc, docType, path) : field.instant ? new Date().toISOString() : (c?.defaults?.[path] ?? null);
      if (field === SHOWN) shown[path] = shown[path] !== false;
    }
    return { shown, before, doc };
  });
  const [values, setValues] = useState(start.shown);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [leaving, setLeaving] = useState(false);
  const save = useSave(api.site.save);
  const create = useSave(api.site.create);
  const remove = useSave(api.site.remove);
  const pending = save.pending || create.pending || remove.pending;

  const moved = ({ path, field }: Entry) => (field.kind === "oui" ? (values[path] === true) !== (start.shown[path] === true) : !untouched(values[path], start.shown[path]));
  const changed = entries.filter(moved);
  const dirty = changed.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // le panneau sélectionne tout le premier champ : une touche suffirait à l'effacer
  useEffect(() => {
    // le message précédent couvrirait les boutons du panneau
    toast.dismiss();
    const t = setTimeout(() => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && box.current?.contains(el) && el.type === "text") el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => clearTimeout(t);
  }, []);

  const set = (path: string, v: unknown) => {
    setValues((all) => ({ ...all, [path]: v }));
    setErrors(({ [path]: _, ...rest }) => (void _, rest));
  };
  const submit = async () => {
    if (pending) return;
    if (docId && !dirty) return onClose();
    const found: Record<string, string> = {};
    for (const { path, field } of docId ? changed : entries) {
      try {
        cleanField(field, values[path], start.before[path]);
      } catch (e) {
        found[path] = e instanceof ConvexError ? String(e.data) : "Vérifiez ce champ.";
      }
    }
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => box.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" }));
      return;
    }
    const done = docId
      ? await save.run({
          docId, docType, docLabel: docName(start.doc, docType),
          changes: changed.map(({ path, field }) => ({ path, before: J(start.before[path] ?? null), after: J((field === SHOWN && values[path] === true && start.before[path] === null ? null : values[path]) ?? null) })),
        }, "Modification prête. Elle n'est pas encore en ligne.")
      : await create.run({
          docType, values: entries.filter(({ path }) => values[path] !== null).map(({ path }) => ({ path, value: J(values[path]) })),
          order: c?.sort === "order" ? 1 + Math.max(0, ...listed(site.next, docType).map((d) => (typeof d.order === "number" ? d.order : 0))) : undefined,
        }, `C'est prêt. ${c?.many === "avis" || c?.type === "pack" ? "Il" : ["post"].includes(docType) ? "Il" : "Elle"} n'est pas encore en ligne.`);
    if (done !== undefined) onClose();
  };
  const takeOut = async () => {
    if (docId && c && (await remove.run({ docId, docType, before: J(site.live.has(docId) ? bare(site.live.get(docId) as SiteDoc) : null) }, site.live.has(docId) ? "Retrait prêt. Il n'est pas encore en ligne." : "C'est retiré.")) !== undefined) onClose();
  };

  return (
    <>
      <Panel
        open wide title={title} onClose={() => (dirty ? setLeaving(true) : onClose())}
        footer={
          <>
            {c && docId ? <ActionButton variant="ghost" icon={Trash2Icon} className="mr-auto text-destructive max-sm:px-2" pending={remove.pending} disabled={pending} onClick={() => void takeOut()}>Retirer du site</ActionButton> : null}
            <Button type="button" variant="outline" className={c && docId ? "max-sm:hidden" : undefined} onClick={() => (dirty ? setLeaving(true) : onClose())}>Revenir</Button>
            <ActionButton type="submit" form={id} pending={pending}>Enregistrer</ActionButton>
          </>
        }
      >
        <form
          id={id} ref={box} noValidate className="flex flex-col gap-8"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {sections.map((s) => (
            <section key={s.key} className="flex flex-col gap-6">
              {sections.length > 1 ? <h3 className="border-b pb-2 font-serif text-lg">{s.title}</h3> : null}
              {s.note ? <p className="text-muted-foreground">{s.note}</p> : null}
              {s.toggle ? (
                <Field orientation="horizontal" className="rounded-lg bg-muted px-4 py-3">
                  <FieldLabel htmlFor={`${id}-${s.key}`} className="flex-1">{SHOWN.label}</FieldLabel>
                  <Switch id={`${id}-${s.key}`} checked={values[`${s.base}.enabled`] === true} onCheckedChange={(v) => set(`${s.base}.enabled`, v)} />
                </Field>
              ) : null}
              {s.fields.map((f) => {
                const path = fullPath(s, f);
                return <SiteField key={path} field={f} value={values[path]} error={errors[path]} original={fallbackOf(docType, path)} onChange={(v) => set(path, v)} />;
              })}
            </section>
          ))}
        </form>
      </Panel>
      <Confirm open={leaving} onOpenChange={setLeaving} title="Quitter sans enregistrer ?" text="Ce que vous venez de saisir sera perdu." confirm="Quitter" danger onConfirm={onClose} />
    </>
  );
}
