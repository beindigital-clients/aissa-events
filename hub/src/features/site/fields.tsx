"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAction } from "convex/react";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Field as Def } from "@convex/model/siteFields";
import { cropTo, imageSize, same, type Crop } from "@convex/model/siteModel";
import { blocksToTitle, newKey, titleToBlocks, type Block } from "@convex/model/siteRich";
import { Choice, DayInput, FileButton, Pick, QtyInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useFile } from "@/features/catalog/pieces";
import { errorText } from "@/lib/save";
import { cn } from "@/lib/utils";
import { dayInParis, clockInParis } from "@shared/dates";
import { listed, nameOf, SitePhoto, useSite, type Photo } from "./data";
import { RichText } from "./rich-text";
import { itemName } from "./values";

type Bag = Record<string, unknown>;
interface Props { field: Def; value: unknown; onChange: (v: unknown) => void; error?: string; /** Texte d'origine du site, repris si le champ est vidé. */ original?: unknown }
const rows = (v: unknown): Bag[] => (Array.isArray(v) ? (v as Bag[]) : []);

/** Un champ du site, selon son genre. */
export function SiteField({ field, value, onChange, error, original }: Props) {
  const id = useId();
  const label = `${id}-l`;
  const note = `${id}-n`;
  const text = typeof value === "string" ? value : "";
  const length = ["texte", "long", "titre"].includes(field.kind) ? text.length : 0;
  const tooLong = field.max !== undefined && length > field.max;
  const hint = length && tooLong ? `${length} caractères, ${field.max} au maximum.` : length && field.ideal && length > field.ideal * 1.25 ? `${length} caractères. Jusqu'à ${field.ideal}, le texte s'affiche mieux.` : field.kind === "mots" ? "Un élément par ligne." : null;
  const original_ = original !== null && original !== undefined && (value === null || value === "") ? "Laissé vide, le site reprend son texte d'origine." : null;
  const help = [field.help, hint, original_].filter(Boolean).join(" ");
  const described = help ? note : undefined;
  const bad = !!error || tooLong;

  if (field.kind === "oui")
    return (
      <Field orientation="horizontal">
        <div className="flex flex-1 flex-col gap-0.5"><FieldLabel htmlFor={id}>{field.label}</FieldLabel>{field.help ? <FieldDescription id={note}>{field.help}</FieldDescription> : null}</div>
        <Switch id={id} checked={value === true} onCheckedChange={onChange} aria-describedby={described} />
      </Field>
    );

  const control = (): ReactNode => {
    switch (field.kind) {
      case "texte":
        return <Input id={id} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={bad} aria-describedby={described} />;
      case "long":
        return <Textarea id={id} value={text} rows={3} onChange={(e) => onChange(e.target.value)} aria-invalid={bad} aria-describedby={described} />;
      case "titre":
        return <RichText id={id} labelledBy={label} describedBy={described} simple invalid={bad} start={titleToBlocks(text)} onChange={(b) => onChange(blocksToTitle(b))} />;
      case "riche":
        return <RichText id={id} labelledBy={label} describedBy={described} invalid={bad} start={rows(value) as Block[]} onChange={onChange} />;
      case "nombre":
        return <QtyInput id={id} qty={typeof value === "number" ? value : undefined} onQty={(n) => onChange(n ?? null)} className="max-w-40" aria-invalid={bad} aria-describedby={described} />;
      case "jour":
        return <DayInput id={id} className="max-w-52" day={field.instant && text ? dayInParis(Date.parse(text)) : text} onDay={(d) => onChange(!d ? null : field.instant ? instant(d, text) : d)} aria-invalid={bad} aria-describedby={described} />;
      case "lien":
        return <Input id={id} type="url" inputMode="url" placeholder="https://www.exemple.fr" value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={bad} aria-describedby={described} />;
      case "mots":
        return <Textarea id={id} rows={4} value={(value as string[] | null)?.join("\n") ?? ""} onChange={(e) => onChange(e.target.value ? e.target.value.split("\n") : null)} aria-invalid={bad} aria-describedby={described} />;
      case "choix":
        return <Pick id={id} value={field.options?.some((o) => o.value === value) ? text : undefined} onChange={onChange} options={field.options ?? []} invalid={bad} />;
      case "cases": {
        const on = value === null || value === undefined ? [] : ([value].flat() as string[]);
        if (field.max === 1) return <Pick id={id} value={on.length === 1 ? on[0] : undefined} onChange={(v) => onChange([v])} options={field.options ?? []} invalid={bad} />;
        return (
          <div className="flex flex-col">
            {field.options!.map((o) => (
              <label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-3">
                <Checkbox checked={on.includes(o.value)} onCheckedChange={(c) => onChange(c ? field.options!.map((x) => x.value).filter((x) => x === o.value || on.includes(x)) : on.filter((x) => x !== o.value))} />
                {o.label}
              </label>
            ))}
          </div>
        );
      }
      case "photo":
        return <PhotoField value={value as Photo | null} onChange={onChange} required={field.required} />;
      case "bouton":
        return <ButtonField id={id} value={value as Bag | null} onChange={onChange} />;
      case "fiche": {
        const ref = (value as Bag | null)?._ref as string | undefined;
        return <RefPick id={id} type={field.ref!} value={ref} onChange={(r) => onChange(r ? { _type: "reference", _ref: r } : null)} clear />;
      }
      default:
        return <ListField field={field} value={rows(value)} onChange={(v) => onChange(v.length ? v : null)} labelledBy={label} />;
    }
  };
  const grouped = ["photo", "photos", "liste", "boutons", "bouton", "fiches", "riche", "titre"].includes(field.kind) || (field.kind === "cases" && field.max !== 1);
  return (
    <Field data-invalid={bad || undefined} aria-labelledby={grouped ? label : undefined}>
      {grouped ? <span id={label} className="text-sm font-medium">{field.label}</span> : <FieldLabel htmlFor={id}>{field.label}</FieldLabel>}
      {control()}
      {error ? <FieldError>{error}</FieldError> : null}
      {help ? <FieldDescription id={note} className={cn(tooLong && "text-destructive")}>{help}</FieldDescription> : null}
    </Field>
  );
}
/** Le même jour à la même heure qu'avant ; midi pour une date neuve. */
const instant = (day: string, before: string): string => {
  const time = before ? clockInParis(Date.parse(before)) : "12:00";
  const guess = Date.parse(`${day}T${time}:00Z`);
  const [h, m] = clockInParis(guess).split(":").map(Number);
  const [wh, wm] = time.split(":").map(Number);
  let shift = h * 60 + m - (wh * 60 + wm);
  if (shift < -720) shift += 1440;
  return new Date(guess - shift * 60_000).toISOString();
};

// ------------------------------------------------------------------------------------------------ photo

const SHAPES: { value: string; label: string; ratio: number | null }[] = [{ value: "entiere", label: "Entière", ratio: null }, { value: "paysage", label: "Paysage", ratio: 3 / 2 }, { value: "carre", label: "Carré", ratio: 1 }, { value: "portrait", label: "Portrait", ratio: 4 / 5 }];
const place = (c: Crop): number => {
  const [a, b] = c.left + c.right > 0 ? [c.left, c.right] : [c.top, c.bottom];
  return a + b > 0 ? a / (a + b) : 0.5;
};

function PhotoField({ value, onChange, required, onRemove }: { value: Photo | null; onChange: (v: unknown) => void; required?: boolean; onRemove?: () => void }) {
  const id = useId();
  const { upload, pending } = useFile();
  const send = useAction(api.site.photo);
  const [sending, setSending] = useState(false);
  const latest = useRef(value);
  useEffect(() => void (latest.current = value), [value]);
  const pick = async (file: File) => {
    setSending(true);
    try {
      const up = await upload(file);
      if (!up) return;
      const ref = await send({ storageId: up.storageId });
      // une autre photo demande une autre description
      onChange({ ...(latest.current?._key ? { _key: latest.current._key } : {}), _type: "imageWithAlt", asset: { _type: "reference", _ref: ref }, alt: "" });
    } catch (e) {
      toast.error(errorText(e), { duration: 9000 });
    } finally {
      setSending(false);
    }
  };
  const busy = pending || sending;
  const file = <FileButton accept="image/jpeg,image/png,image/webp" pending={busy} onFile={(f) => void pick(f)}>{busy ? "Envoi de la photo" : value ? "Changer la photo" : "Choisir une photo"}</FileButton>;
  const ref = value?.asset?._ref;
  const size = ref ? imageSize(ref) : null;
  if (!value || !size) return <div>{file}</div>;
  const crop = value.crop;
  const at = crop ? place(crop) : 0.5;
  const shape = !crop ? "entiere" : SHAPES.find((s) => s.ratio && Object.entries(cropTo(size, s.ratio, at)).every(([k, v]) => Math.abs(v - (crop[k as keyof Crop] ?? 0)) < 0.01))?.value;
  const frame = (ratio: number | null, where: number) => onChange({ ...value, crop: ratio ? { _type: "sanity.imageCrop", ...cropTo(size, ratio, where) } : undefined });
  const ratio = SHAPES.find((s) => s.value === shape)?.ratio ?? null;
  const cut = ratio ? cropTo(size, ratio, 0.5) : null;
  const slides = cut && cut.left + cut.right + cut.top + cut.bottom > 0.01;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <SitePhoto photo={value} width={800} className="max-h-72 w-full max-w-60" />
        <div className="flex flex-wrap gap-2">
          {file}
          {onRemove || !required ? <Button type="button" variant="ghost" onClick={onRemove ?? (() => onChange(null))}><Trash2Icon data-icon="inline-start" />Retirer la photo</Button> : null}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-alt`} className="font-medium">Description de la photo</label>
        <Input id={`${id}-alt`} value={value.alt ?? ""} placeholder="Ce que l'on voit, en quelques mots" onChange={(e) => onChange({ ...value, alt: e.target.value })} aria-describedby={`${id}-altn`} />
        <p id={`${id}-altn`} className="text-muted-foreground">Lue aux personnes qui ne voient pas l&apos;image, et par Google.</p>
      </div>
      <div className="flex flex-col gap-2">
        <span className="font-medium">Cadrage</span>
        <Choice value={shape ?? "autre"} label="Cadrage" onChange={(v) => v !== "autre" && frame(SHAPES.find((s) => s.value === v)?.ratio ?? null, 0.5)} options={[...SHAPES.map(({ value: v, label }) => ({ value: v, label })), ...(shape ? [] : [{ value: "autre", label: "Actuel" }])]} />
        {slides ? (
          <label className="flex items-center gap-3 text-muted-foreground">
            {cut.left > 0 ? "Gauche" : "Haut"}
            <input type="range" min={0} max={100} step={1} value={Math.round(at * 100)} aria-label="Partie de la photo à montrer" onChange={(e) => frame(ratio, Number(e.target.value) / 100)} className="h-10 max-w-64 flex-1 accent-primary" />
            {cut.left > 0 ? "Droite" : "Bas"}
          </label>
        ) : null}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ bouton du site

const TARGETS = [{ value: "form", label: "Formulaire de contact" }, { value: "/", label: "Accueil" }, { value: "/mariage", label: "Mariages" }, { value: "/espace-events", label: "Espace Events" }, { value: "/entreprises", label: "Entreprises" }, { value: "/realisations", label: "Réalisations" }, { value: "/blog", label: "Blog" }];
const ANCHORS: Record<string, string> = { contact: "le formulaire de contact", packs: "les packs", universes: "vos services", faq: "les questions fréquentes", testimonials: "les avis" };
const LEGACY: Record<string, string> = { "/evenements-pro": "/entreprises", "/espace-emerainville": "/espace-events" };
const chosen = (v: Bag | null): string | undefined => {
  if (!v?.type) return undefined;
  if (["form", "calendly", "booking"].includes(String(v.type)) || (v.type === "anchor" && v.anchor === "contact") || v.internalPath === "/#contact") return "form";
  if (v.type === "external") return "adresse";
  const path = LEGACY[String(v.internalPath)] ?? String(v.internalPath);
  return v.type === "internal" && TARGETS.some((t) => t.value === path) ? path : "actuel";
};
/** Où mène un bouton, en clair. */
export function buttonTarget(v: Bag): string {
  const c = chosen(v);
  if (c === "adresse") return String(v.externalUrl ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || "une adresse à préciser";
  if (c === "actuel") return v.type === "anchor" ? `${ANCHORS[String(v.anchor)] ?? "une partie de la page"}, plus bas` : `la page ${String(v.internalPath ?? "")}`;
  return c === "form" ? "le formulaire de contact" : c ? `la page ${TARGETS.find((t) => t.value === c)?.label}` : "une page à préciser";
}
function ButtonField({ id, value, onChange }: { id: string; value: Bag | null; onChange: (v: unknown) => void }) {
  // la destination d'origine reste proposée, même après un essai
  const [kept] = useState(() => (chosen(value) === "actuel" ? value : null));
  const now = chosen(value);
  const to = (v: string) => {
    const base = { _type: "cta", label: "", variant: "primary", ...value, internalPath: undefined, externalUrl: undefined, anchor: undefined };
    onChange(v === "actuel" ? { ...base, type: kept?.type, internalPath: kept?.internalPath, anchor: kept?.anchor } : v === "form" ? { ...base, type: "form" } : v === "adresse" ? { ...base, type: "external", externalUrl: "" } : { ...base, type: "internal", internalPath: v });
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-muted-foreground">Texte du bouton</label>
        <Input id={id} value={String(value?.label ?? "")} maxLength={40} onChange={(e) => onChange(e.target.value || value?.type ? { _type: "cta", variant: "primary", type: "form", ...value, label: e.target.value } : null)} />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-to`} className="text-muted-foreground">Il mène vers</label>
        <Pick id={`${id}-to`} value={now} onChange={to} options={[...TARGETS, { value: "adresse", label: "Une autre adresse" }, ...(kept ? [{ value: "actuel", label: buttonTarget(kept).replace(/^./, (c) => c.toUpperCase()) }] : [])]} />
      </div>
      {now === "adresse" ? (
        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor={`${id}-url`} className="text-muted-foreground">Adresse</label>
          <Input id={`${id}-url`} type="url" value={String(value?.externalUrl ?? "")} placeholder="https://www.exemple.fr" onChange={(e) => onChange({ ...value, externalUrl: e.target.value })} />
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ listes

function RefPick({ id, type, value, onChange, skip = [], clear, placeholder }: { id?: string; type: string; value?: string; onChange: (ref: string | null) => void; skip?: string[]; clear?: boolean; placeholder?: string }) {
  const { next } = useSite();
  const options = listed(next, type).filter((d) => !skip.includes(d._id)).map((d) => ({ value: d._id, label: nameOf(next, d._id) }));
  return (
    <div className="flex items-center gap-2">
      <Pick id={id} value={value && options.some((o) => o.value === value) ? value : undefined} onChange={onChange} options={options} placeholder={placeholder} label={placeholder} disabled={!options.length} />
      {clear && value ? <Button type="button" variant="ghost" onClick={() => onChange(null)}>Retirer</Button> : null}
    </div>
  );
}

const IconAction = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) => <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>{children}</Button>;

/** Éléments d'une liste : ouvrir pour modifier, monter, descendre, retirer, ajouter. */
function ListField({ field, value, onChange, labelledBy }: { field: Def; value: Bag[]; onChange: (v: Bag[]) => void; labelledBy: string }) {
  const { next } = useSite();
  const [open, setOpen] = useState<string | null>(null);
  const latest = useRef(value);
  useEffect(() => void (latest.current = value), [value]);
  const kind = field.kind;
  const name = (x: Bag) => (kind === "fiches" ? nameOf(next, String(x._ref)) : kind === "boutons" ? String(x.label || "Nouveau bouton") : kind === "photos" ? String(x.alt || "Photo à décrire") : itemName(field, x));
  const key = (x: Bag, i: number) => String(x._key ?? i);
  const put = (i: number, v: Bag) => onChange(value.map((x, j) => (j === i ? v : x)));
  const swap = (i: number, j: number) => onChange(value.map((x, k) => (k === i ? value[j] : k === j ? value[i] : x)));
  const remove = (i: number) => {
    const gone = value[i];
    onChange(value.filter((_, j) => j !== i));
    toast(`« ${name(gone)} » est retiré de la liste.`, { action: { label: "Annuler", onClick: () => onChange([...latest.current.slice(0, i), gone, ...latest.current.slice(i)]) } });
  };
  const add = (x: Bag = {}) => {
    const _key = newKey();
    onChange([...value, { ...x, _key }]);
    if (kind !== "fiches") setOpen(_key);
  };
  const full = field.max !== undefined && value.length >= field.max;
  const fixed = field.min !== undefined && field.min === field.max;
  return (
    <div className="flex flex-col gap-3">
      {value.length ? (
        <ol aria-labelledby={labelledBy} className="divide-y overflow-hidden rounded-lg border">
          {value.map((x, i) => {
            const k = key(x, i);
            const shown = open === k;
            return (
              <li key={k}>
                <div className="flex items-center gap-1 py-1 pr-1 pl-3.5">
                  {kind === "fiches" ? <span className="min-w-0 flex-1 truncate py-2">{name(x)}</span> : (
                    <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : k)} className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                      {kind === "photos" ? <SitePhoto photo={x as Photo} width={160} decorative className="w-12 shrink-0" /> : null}
                      <span className="min-w-0 flex-1 truncate font-medium">{name(x)}</span>
                      <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", shown && "rotate-180")} />
                    </button>
                  )}
                  {value.length > 1 ? <><IconAction label={`Monter « ${name(x)} »`} disabled={!i} onClick={() => swap(i, i - 1)}><ArrowUpIcon /></IconAction><IconAction label={`Descendre « ${name(x)} »`} disabled={i === value.length - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon /></IconAction></> : null}
                  {fixed ? null : <IconAction label={`Retirer « ${name(x)} »`} onClick={() => remove(i)}><Trash2Icon /></IconAction>}
                </div>
                {shown ? (
                  <div className="flex flex-col gap-5 border-t bg-background px-3.5 py-4">
                    {kind === "photos" ? <PhotoField value={x as Photo} onChange={(v) => put(i, { ...(v as Bag), _key: k })} onRemove={() => remove(i)} />
                      : kind === "boutons" ? <ButtonField id={`b-${k}`} value={x} onChange={(v) => put(i, { ...((v as Bag | null) ?? { _type: "cta", variant: "primary" }), _key: k })} />
                        : field.fields!.map((f) => <SiteField key={f.path} field={f} value={x[f.path] ?? null} onChange={(v) => put(i, { ...x, [f.path]: v ?? undefined })} />)}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      {fixed ? null : full ? <p className="text-muted-foreground">{field.max} au maximum. Retirez-en pour en ajouter.</p>
        : kind === "fiches" ? <RefPick key={value.length} type={field.ref!} skip={value.map((x) => String(x._ref))} onChange={(r) => r && add({ _type: "reference", _ref: r })} placeholder={`Ajouter ${field.one}`} />
          : kind === "photos" ? <AddPhoto onAdd={add} />
            : <Button type="button" variant="outline" className="self-start" onClick={() => add(kind === "boutons" ? { _type: "cta", variant: value.length ? "secondary" : "primary", type: "form" } : {})}><PlusIcon data-icon="inline-start" />Ajouter {field.one}</Button>}
    </div>
  );
}
function AddPhoto({ onAdd }: { onAdd: (x: Bag) => void }) {
  // le champ photo rend une photo complète : elle rejoint alors la liste
  return <PhotoField value={null} onChange={(v) => onAdd(v as Bag)} />;
}
export const untouched = (a: unknown, b: unknown): boolean => same(a === "" ? null : a, b === "" ? null : b);
