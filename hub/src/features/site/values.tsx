"use client";

import { createContext, Fragment, useContext, type ReactNode } from "react";
import { ArrowDownUpIcon } from "lucide-react";
import { fullPath, sectionsOf, type Field } from "@convex/model/siteFields";
import { getPath, same, withoutItalic, type SiteDoc } from "@convex/model/siteModel";
import { plainText } from "@convex/model/siteRich";
import { cn } from "@/lib/utils";
import { longDay, dayInParis } from "@shared/dates";
import { formatQty } from "@shared/money";
import { buttonTarget } from "./fields";
import { nameOf, SitePhoto, useSite, type Photo } from "./data";

type Bag = Record<string, unknown>;
const list = (v: unknown): Bag[] => (Array.isArray(v) ? (v as Bag[]) : []);
export const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

/** Un titre comme sur le site : ses lignes, et son italique. */
export const Title = ({ text }: { text: string }) => (
  <>
    {text.split("\n").map((l, i) => (
      <Fragment key={i}>
        {i ? <br /> : null}
        {l.split(/(_[^_]+_)/).map((t, j) => (/^_[^_]+_$/.test(t) ? <em key={j} className="text-primary">{t.slice(1, -1)}</em> : t))}
      </Fragment>
    ))}
  </>
);
/** Nom court d'un élément de liste : ses deux premiers textes. */
export const itemName = (field: Field, item: Bag): string => {
  const parts = (field.fields ?? []).filter((f) => ["texte", "titre", "long", "choix"].includes(f.kind)).map((f) => (f.kind === "choix" ? (f.options?.find((o) => o.value === item[f.path])?.label ?? "") : withoutItalic(String(item[f.path] ?? "")))).filter(Boolean);
  const joined = field.fields?.[1]?.path === "italic" || field.fields?.[0]?.path === "italic" || field.fields?.[1]?.path === "titleItalic" ? parts.slice(0, 2).join(" ") : parts[0];
  return joined || "Sans titre";
};

/** La valeur d'un champ, à lire. `brief` : version courte pour la page. */
export function Value({ field, value, brief }: { field: Field; value: unknown; brief?: boolean }): ReactNode {
  const { next } = useSite();
  if (isEmpty(value)) return <span className="text-muted-foreground">Vide</span>;
  const clamp = brief ? "line-clamp-3" : "";
  switch (field.kind) {
    case "titre":
      return <span className={cn("block font-serif text-lg leading-snug", clamp)}><Title text={String(value)} /></span>;
    case "riche":
      return <span className={cn("block whitespace-pre-line", brief && "line-clamp-4")}>{plainText(value)}</span>;
    case "photo":
      return (
        <span className="flex items-start gap-3">
          <SitePhoto photo={value as Photo} width={400} decorative className="w-28 shrink-0" />
          <span className="text-muted-foreground">{String((value as Photo).alt ?? "")}</span>
        </span>
      );
    case "photos": {
      const shown = list(value).slice(0, brief ? 6 : 60);
      return <span className="flex flex-wrap items-center gap-2">{shown.map((p, i) => <SitePhoto key={String(p._key ?? i)} photo={p as Photo} width={200} className="h-20" />)}{list(value).length > shown.length ? <span className="text-muted-foreground">et {list(value).length - shown.length} autres</span> : null}</span>;
    }
    case "mots":
      return <span className={clamp}>{(value as string[]).join(", ")}</span>;
    case "choix":
      return field.options?.find((o) => o.value === value)?.label ?? "À préciser";
    case "cases":
      return [value].flat().map((v) => field.options?.find((o) => o.value === v)?.label ?? String(v)).join(", ");
    case "oui":
      return value ? "Oui" : "Non";
    case "nombre":
      return formatQty(value as number);
    case "jour":
      return longDay(field.instant ? dayInParis(Date.parse(String(value))) : String(value));
    case "bouton":
      return <ButtonValue value={value as Bag} />;
    case "boutons":
      return <span className="flex flex-wrap gap-x-5 gap-y-1">{list(value).map((b, i) => <ButtonValue key={String(b._key ?? i)} value={b} />)}</span>;
    case "liste":
      return <span className={clamp}>{list(value).map((x) => itemName(field, x)).join(", ")}</span>;
    case "fiche":
      return nameOf(next, String((value as Bag)._ref));
    case "fiches":
      return <span className={clamp}>{list(value).map((x) => nameOf(next, String(x._ref))).join(", ")}</span>;
    default:
      return <span className={cn("block whitespace-pre-line", clamp)}>{String(value)}</span>;
  }
}
const ButtonValue = ({ value }: { value: Bag }) => <span><span className="font-medium">{String(value.label ?? "")}</span> <span className="text-muted-foreground">vers {buttonTarget(value)}</span></span>;

// ------------------------------------------------------------------------------------------------ avant et après

const Side = ({ title, tone, children }: { title: string; tone?: "after"; children: ReactNode }) => (
  <div className={cn("flex min-w-0 flex-col gap-1 rounded-lg px-3.5 py-3 wrap-break-word", tone ? "bg-tone-green-soft" : "bg-muted")}>
    <p className={cn("text-xs font-medium", tone ? "text-tone-green" : "text-muted-foreground")}>{title}</p>
    <div>{children}</div>
  </div>
);
/** Quand le site a changé entre-temps, « avant » n'est plus juste : ce sont deux versions à départager. */
export const SideNames = createContext<[string, string]>(["Avant", "Après"]);
function Sides({ before, after }: { before: ReactNode; after: ReactNode }) {
  const [was, now] = useContext(SideNames);
  return <div className="grid gap-2 sm:grid-cols-2"><Side title={was}>{before}</Side><Side title={now} tone="after">{after}</Side></div>;
}

/** Une liste change souvent sur un seul élément : on ne montre que lui. */
export function Compare({ field, before, after }: { field: Field; before: unknown; after: unknown }): ReactNode {
  const keyed = ["liste", "boutons", "photos", "fiches"].includes(field.kind) && [...list(before), ...list(after)].every((x) => typeof x._key === "string");
  if (field.kind === "riche") {
    const [a, b] = [list(before), list(after)];
    const [was, now] = [new Set(a.map((x) => JSON.stringify(x))), new Set(b.map((x) => JSON.stringify(x)))];
    const [gone, added] = [a.filter((x) => !now.has(JSON.stringify(x))), b.filter((x) => !was.has(JSON.stringify(x)))];
    const moved = !gone.length && !added.length;
    const style = plainText(gone) === plainText(added);
    return moved ? <p className="text-muted-foreground">Les paragraphes ont changé de place.</p> : <div className="flex flex-col gap-2"><Sides before={<Value field={field} value={gone} />} after={<Value field={field} value={added} />} />{style ? <p className="text-muted-foreground">Le texte est le même, sa mise en forme change.</p> : null}</div>;
  }
  if (!keyed || isEmpty(before) || isEmpty(after)) return <Sides before={<Value field={field} value={before} />} after={<Value field={field} value={after} />} />;
  const [a, b] = [new Map(list(before).map((x) => [x._key, x])), new Map(list(after).map((x) => [x._key, x]))];
  const one: Field = field.kind === "boutons" ? { ...field, kind: "bouton" } : field.kind === "photos" ? { ...field, kind: "photo" } : field.kind === "fiches" ? { ...field, kind: "fiche" } : field;
  const show = (x: Bag) => (field.kind === "liste" ? <dl className="flex flex-col gap-1.5">{field.fields!.filter((f) => !isEmpty(x[f.path])).map((f) => <div key={f.path}><dt className="text-muted-foreground">{f.label}</dt><dd><Value field={f} value={x[f.path]} /></dd></div>)}</dl> : <Value field={one} value={x} />);
  const common = [...a.keys()].filter((k) => b.has(k));
  const moved = !same(common, [...b.keys()].filter((k) => a.has(k)));
  return (
    <div className="flex flex-col gap-4">
      {[...a].filter(([k]) => !b.has(k)).map(([k, x]) => <Side key={String(k)} title="Retiré">{show(x)}</Side>)}
      {[...b].filter(([k]) => !a.has(k)).map(([k, x]) => <Side key={String(k)} title="Ajouté" tone="after">{show(x)}</Side>)}
      {common.filter((k) => !same(a.get(k), b.get(k))).map((k) => {
        const [x, y] = [a.get(k)!, b.get(k)!];
        if (field.kind !== "liste") return <Sides key={String(k)} before={show(x)} after={show(y)} />;
        return (
          <div key={String(k)} className="flex flex-col gap-2">
            <p className="font-medium">{itemName(field, y)}</p>
            {field.fields!.filter((f) => !same(x[f.path], y[f.path])).map((f) => <div key={f.path} className="flex flex-col gap-1.5"><p className="text-muted-foreground">{f.label}</p><Compare field={f} before={x[f.path]} after={y[f.path]} /></div>)}
          </div>
        );
      })}
      {moved ? <div className="flex flex-col gap-1"><p className="flex items-center gap-2 text-muted-foreground"><ArrowDownUpIcon className="size-4" />Nouvel ordre</p><Value field={field} value={after} /></div> : null}
    </div>
  );
}

/** Le contenu d'une fiche entière, pour une fiche ajoutée ou retirée. */
export function WholeDoc({ doc, docType }: { doc: SiteDoc; docType: string }) {
  const rows = sectionsOf(docType).flatMap((s) => s.fields.map((f) => ({ f, path: fullPath(s, f), value: getPath(doc, fullPath(s, f)) }))).filter((r) => !isEmpty(r.value) && r.value !== false);
  return <dl className="flex flex-col gap-2">{rows.map((r) => <div key={r.path}><dt className="text-muted-foreground">{r.f.label}</dt><dd><Value field={r.f} value={r.value} brief /></dd></div>)}</dl>;
}
