/** Brouillons du site : contrôle d'une saisie, superposition au contenu en ligne, préparation de la mise en ligne. Calculs purs. */
import { ConvexError } from "convex/values";
import { checkRich, newKey, safeHref } from "./siteRich";
import { collectionOf, findField, isSingleton, PAGES, sectionsOf, type Field } from "./siteFields";

export type SiteDoc = { _id: string; _type: string; _rev?: string; _createdAt?: string; _updatedAt?: string } & Record<string, unknown>;
/** `path` vide : la fiche entière. `before` absent : fiche créée ; `after` absent : fiche retirée. */
export interface Draft { _id: string; docId: string; docType: string; docLabel: string; path: string; label: string; before: string; after: string; updatedAt: number }
export interface Change { path: string; label: string; before: string; after: string }

const fail = (m: string) => new ConvexError(m);
type Bag = Record<string, unknown>;
const isBag = (x: unknown): x is Bag => !!x && typeof x === "object" && !Array.isArray(x);

/** Forme stable : l'ordre des clés ne compte pas, et une clé vide équivaut à une clé absente. */
export const stable = (x: unknown): string =>
  Array.isArray(x) ? `[${x.map(stable).join()}]` : isBag(x) ? `{${Object.keys(x).filter((k) => x[k] !== undefined && x[k] !== null).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join()}}` : JSON.stringify(x ?? null);
export const same = (a: unknown, b: unknown): boolean => stable(a) === stable(b);
export const bare = (d: SiteDoc): SiteDoc => {
  const { _rev, _createdAt, _updatedAt, ...rest } = d;
  void [_rev, _createdAt, _updatedAt];
  return rest as SiteDoc;
};

export const getPath = (doc: unknown, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (isBag(o) ? o[k] : undefined), doc) ?? null;
/** Une copie avec cette valeur. Un objet manquant est créé avec le `_type` du schéma ; une valeur vide retire le champ. */
export function setPath<T extends Bag>(doc: T, path: string, value: unknown, docType = String(doc._type ?? "")): T {
  const put = (o: Bag, keys: string[], at: string): Bag => {
    const [k, ...rest] = keys;
    const next: Bag = { ...o };
    if (!rest.length) {
      if (value === null || value === undefined) delete next[k];
      else next[k] = value;
      return next;
    }
    const here = at ? `${at}.${k}` : k;
    if (!isBag(next[k]) && (value === null || value === undefined)) return next;
    const type = sectionsOf(docType).find((s) => s.base === here)?.type;
    next[k] = put(isBag(next[k]) ? (next[k] as Bag) : type ? { _type: type } : {}, rest, here);
    return next;
  };
  return put(doc, path.split("."), "") as T;
}

// ------------------------------------------------------------------------------------------------ noms

export const slugify = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
/** Les mots entre _tirets bas_ s'affichent en italique sur le site. */
export const withoutItalic = (s: string): string => s.replace(/_([^_]+)_/g, "$1").replace(/\s*\n\s*/g, " ");
export function docName(doc: Bag | undefined, type = String(doc?._type ?? "")): string {
  const page = PAGES.find((p) => p.doc === type);
  if (page) return page.name;
  const c = collectionOf(type);
  return withoutItalic(String(doc?.[c?.name ?? "title"] ?? "")).trim() || "Sans nom";
}
/** Un avis repris de Google par le site : le prochain passage remplacerait toute modification. */
export const fromGoogle = (docId: string): boolean => docId.startsWith("google-review-");
/** « 06 61 94 88 59 » devient « +33661948859 », que le téléphone sait composer. */
export const phoneLink = (s: string): string => s.replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/^0/, "+33");

// ------------------------------------------------------------------------------------------------ contrôle

const ASSET = /^image-[A-Za-z0-9]+-(\d+)x(\d+)-[a-z0-9]+$/;
const ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;
export const isDocId = (s: string): boolean => ID.test(s);
const text = (v: unknown): string => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ");
const chars = (n: number): string => `${n} caractère${n > 1 ? "s" : ""}`;

/** La valeur à garder, ou une erreur lisible. `previous` : la valeur en ligne, dont on conserve ce que le hub ne connaît pas. */
export function cleanField(field: Field, value: unknown, previous: unknown): unknown {
  const name = `« ${field.label} »`;
  const out = clean(field, value, previous, name);
  if (out === null && field.required) throw fail(field.kind === "photo" ? `Ajoutez une image pour ${name}.` : field.kind === "choix" || field.kind === "cases" ? `Faites un choix pour ${name}.` : `Remplissez ${name}.`);
  return out;
}

function count(field: Field, n: number, name: string) {
  if (field.max !== undefined && n > field.max) throw fail(`${name} : ${field.max} au maximum.`);
  if (field.min !== undefined && n > 0 && n < field.min) throw fail(`${name} : il en faut au moins ${field.min}.`);
}

function clean(field: Field, value: unknown, previous: unknown, name: string): unknown {
  if (value === null || value === undefined) return null;
  switch (field.kind) {
    case "texte":
    case "titre":
    case "long": {
      let s = text(value).trim();
      if (field.kind === "texte") s = s.replace(/\s*\n\s*/g, " ");
      if (!s) return null;
      const max = field.max ?? (field.kind === "long" ? 5000 : 300);
      if (s.length > max) throw fail(`${name} est trop long : ${chars(s.length)}, ${max} au maximum.`);
      if (field.min && s.length < field.min) throw fail(`${name} est trop court : il faut au moins ${chars(field.min)}.`);
      return s;
    }
    case "riche": {
      const blocks = checkRich(value, previous);
      if (!blocks) throw fail(`${name} contient un élément que le hub ne peut pas enregistrer.`);
      return blocks.length ? blocks : null;
    }
    case "oui":
      return value === true;
    case "nombre": {
      if (typeof value !== "number" || !Number.isFinite(value) || value < (field.min ?? 0) || value > (field.max ?? 10_000_000)) throw fail(field.max ? `${name} va de ${field.min ?? 0} à ${field.max}.` : `${name} n'est pas un nombre valable.`);
      return value;
    }
    case "jour": {
      const s = String(value).trim();
      if (!s) return null;
      if (!(field.instant ? /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/ : /^\d{4}-\d{2}-\d{2}$/).test(s) || Number.isNaN(Date.parse(s))) throw fail(`${name} n'est pas une date valable.`);
      return s;
    }
    case "lien": {
      const s = String(value).trim();
      if (!s) return null;
      const href = safeHref(s);
      if (!href || !/^https?:/i.test(href)) throw fail(`${name} doit ressembler à « https://www.exemple.fr ».`);
      return href;
    }
    case "choix": {
      if (!value) return null;
      if (!field.options?.some((o) => o.value === value) && value !== previous) throw fail(`${name} : ce choix n'existe pas.`);
      return value;
    }
    case "cases": {
      const list = Array.isArray(value) ? [...new Set(value)] : [value];
      if (list.some((x) => !field.options?.some((o) => o.value === x))) throw fail(`${name} : ce choix n'existe pas.`);
      if (!list.length) throw fail(`Faites un choix pour ${name}.`);
      count(field, list.length, name);
      return field.max === 1 ? list[0] : list;
    }
    case "mots": {
      if (!Array.isArray(value)) throw fail(`${name} n'est pas valable.`);
      const list = [...new Set(value.map((x) => text(x).replace(/\s+/g, " ").trim()).filter(Boolean))];
      if (list.some((x) => x.length > 200)) throw fail(`${name} : une ligne est trop longue.`);
      count({ ...field, max: field.max ?? 40 }, list.length, name);
      return list.length ? list : null;
    }
    case "photo":
      return photo(value, previous, name);
    case "photos": {
      const list = items(value, name);
      const old = keyed(previous);
      count({ ...field, max: field.max ?? 60 }, list.length, name);
      const out = list.map((x) => {
        const was = old.get(String(x._key));
        if (was && same(was, x)) return was;
        if (was && was._type !== "imageWithAlt") throw fail(`${name} : cet élément ne se modifie pas ici.`);
        return { ...(photo(x, was, name) as Bag), _key: String(x._key || newKey()) };
      });
      return out.length ? out : null;
    }
    case "bouton": {
      if (!isBag(value)) throw fail(`${name} n'est pas valable.`);
      const label = text(value.label).replace(/\s+/g, " ").trim();
      if (!label) return null;
      if (label.length < 2 || label.length > 40) throw fail(`${name} : le texte du bouton va de 2 à 40 caractères.`);
      const was = isBag(previous) ? previous : {};
      const out: Bag = { variant: "primary", ...was, _type: "cta", label, type: value.type };
      const target = value.type === "internal" ? "internalPath" : value.type === "external" ? "externalUrl" : value.type === "anchor" ? "anchor" : null;
      for (const k of ["internalPath", "externalUrl", "anchor"]) delete out[k];
      if (target) {
        const to = String(value[target] ?? "").trim();
        const href = target === "internalPath" ? (/^\/(?![/\\])[^\s]*$/.test(to) ? to : null) : target === "anchor" ? (/^[a-z0-9_-]+$/i.test(to) ? to : null) : safeHref(to);
        if (!href || (target === "externalUrl" && !/^(https?|mailto|tel):/i.test(href))) throw fail(`${name} : indiquez où mène le bouton « ${label} ».`);
        out[target] = href;
      } else if (!["form", "calendly"].includes(String(value.type)) && value.type !== was.type) throw fail(`${name} : indiquez où mène le bouton « ${label} ».`);
      if (["primary", "secondary", "ghost"].includes(String(value.variant))) out.variant = value.variant;
      return out;
    }
    case "boutons":
    case "liste": {
      const list = items(value, name);
      const old = keyed(previous);
      count({ ...field, max: field.max ?? 40 }, list.length, name);
      const out = list.map((x, i) => {
        const was = old.get(String(x._key)) ?? {};
        const _key = String(x._key || newKey());
        const at = `${name}, n° ${i + 1}`;
        if (field.kind === "boutons") {
          const b = clean({ path: "", label: field.label, kind: "bouton" }, x, was, name);
          if (!b) throw fail(`${at} : écrivez le texte du bouton.`);
          return { ...(b as Bag), _key };
        }
        const next: Bag = { ...was, ...(field.itemType ? { _type: field.itemType } : {}), _key };
        for (const f of field.fields ?? []) {
          try {
            const v = cleanField(f, x[f.path], was[f.path]);
            if (v === null) delete next[f.path];
            else next[f.path] = v;
          } catch (e) {
            throw e instanceof ConvexError ? fail(`${at}. ${String(e.data)}`) : e;
          }
        }
        if (!(field.fields ?? []).some((f) => next[f.path] !== undefined)) throw fail(`${at} est vide : remplissez cet élément ou retirez-le.`);
        return next;
      });
      return out.length ? out : null;
    }
    case "fiche": {
      const ref = isBag(value) ? String(value._ref ?? "") : "";
      if (!ref) return null;
      if (!isDocId(ref)) throw fail(`${name} n'est pas valable.`);
      return { ...(isBag(previous) && previous._ref === ref ? previous : { _type: "reference" }), _ref: ref };
    }
    case "fiches": {
      const list = items(value, name);
      const old = keyed(previous);
      if (list.some((x) => !isDocId(String(x._ref ?? "")))) throw fail(`${name} n'est pas valable.`);
      if (new Set(list.map((x) => x._ref)).size < list.length) throw fail(`${name} : le même élément est choisi deux fois.`);
      count(field, list.length, name);
      // une liste vide cacherait tout : sans choix, le site reprend sa sélection automatique
      return list.length ? list.map((x) => ({ ...(old.get(String(x._key)) ?? {}), _type: "reference", _key: String(x._key || newKey()), _ref: x._ref })) : null;
    }
  }
}
const keyed = (x: unknown): Map<string, Bag> => new Map((Array.isArray(x) ? x : []).filter(isBag).map((i) => [String(i._key), i]));
function items(x: unknown, name: string): Bag[] {
  if (!Array.isArray(x) || x.length > 200 || !x.every(isBag)) throw fail(`${name} n'est pas valable.`);
  return x;
}
function photo(value: unknown, previous: unknown, name: string): unknown {
  const ref = isBag(value) && isBag(value.asset) ? String(value.asset._ref ?? "") : "";
  if (!ref) return null;
  const v = value as Bag;
  if (!ASSET.test(ref)) throw fail(`${name} : cette image n'est pas valable.`);
  const alt = text(v.alt).replace(/\s+/g, " ").trim();
  if (alt.length < 3) throw fail(`${name} : décrivez la photo en quelques mots.`);
  if (alt.length > 150) throw fail(`${name} : la description de la photo dépasse 150 caractères.`);
  const was = isBag(previous) && isBag(previous.asset) && previous.asset._ref === ref ? previous : null;
  const out: Bag = { ...(was ?? {}), _type: "imageWithAlt", asset: was?.asset ?? { _type: "reference", _ref: ref }, alt };
  const caption = text(v.caption).replace(/\s+/g, " ").trim().slice(0, 200);
  if (caption) out.caption = caption;
  else delete out.caption;
  delete out.crop;
  if (isBag(v.crop)) {
    const c = v.crop;
    const side = (k: string) => Number(c[k]) || 0;
    const sides = { top: side("top"), bottom: side("bottom"), left: side("left"), right: side("right") };
    if (Object.values(sides).some((n) => n < 0 || n >= 1) || sides.top + sides.bottom >= 0.95 || sides.left + sides.right >= 0.95) throw fail(`${name} : ce recadrage n'est pas valable.`);
    if (Object.values(sides).some((n) => n > 0)) out.crop = was && same(was.crop, c) ? c : { _type: "sanity.imageCrop", ...sides };
    // le point d'intérêt de l'ancien cadre pourrait tomber en dehors du nouveau
    if (!was || !same(was.crop, c)) delete out.hotspot;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ photos

export interface Crop { top: number; bottom: number; left: number; right: number }
export const imageSize = (ref: string): { w: number; h: number } | null => {
  const m = ASSET.exec(ref);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
};
/** Adresse d'une photo : « image-abc-800x600-jpg » devient « …/abc-800x600.jpg ». */
export const imageUrl = (cdn: string, ref: string, width = 800): string => `${cdn}/${ref.replace(/^image-/, "").replace(/-([a-z0-9]+)$/, ".$1")}?w=${width}&auto=format`;
/** Le plus grand cadre de cette proportion, placé entre un bord (0) et l'autre (1). */
export function cropTo(size: { w: number; h: number }, ratio: number, at: number): Crop {
  const wide = size.w / size.h > ratio;
  const cut = 1 - (wide ? (size.h * ratio) / size.w : size.w / ratio / size.h);
  const a = Math.round(cut * at * 1e4) / 1e4;
  const b = Math.max(0, Math.round((cut - a) * 1e4) / 1e4);
  return wide ? { left: a, right: b, top: 0, bottom: 0 } : { top: a, bottom: b, left: 0, right: 0 };
}

// ------------------------------------------------------------------------------------------------ superposition

const parse = (s: string): unknown => JSON.parse(s) as unknown;
export const pack = (v: unknown): string => JSON.stringify(v ?? null);

/** Le site tel qu'il sera après la mise en ligne. */
export function overlay(docs: readonly SiteDoc[], drafts: readonly Draft[]): Map<string, SiteDoc> {
  const out = new Map(docs.map((d) => [d._id, d]));
  for (const d of drafts) {
    if (d.path === "") {
      const after = parse(d.after) as SiteDoc | null;
      if (after) out.set(d.docId, after);
      else out.delete(d.docId);
    } else out.set(d.docId, setPath(out.get(d.docId) ?? { _id: d.docId, _type: d.docType }, d.path, parse(d.after), d.docType));
  }
  return out;
}

/** Retire toute mention d'une fiche : élément de liste enlevé, champ vidé. Rend les champs touchés. */
export function detach(doc: SiteDoc, gone: string): { path: string; value: unknown }[] {
  const GONE = Symbol("retiré");
  const strip = (x: unknown): unknown => {
    if (Array.isArray(x)) {
      const next = x.map(strip).filter((i) => i !== GONE);
      return next;
    }
    if (!isBag(x)) return x;
    if (x._ref === gone) return GONE;
    const out: Bag = {};
    for (const [k, v] of Object.entries(x)) {
      const s = strip(v);
      if (s !== GONE) out[k] = s;
    }
    return out;
  };
  const found: { path: string; value: unknown }[] = [];
  const walk = (o: Bag, at: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (k.startsWith("_")) continue;
      const path = at ? `${at}.${k}` : k;
      if (Array.isArray(v)) {
        const next = strip(v) as unknown[];
        if (!same(next, v)) found.push({ path, value: next.length ? next : null });
      } else if (isBag(v)) {
        if (v._ref === gone) found.push({ path, value: null });
        else walk(v, path);
      }
    }
  };
  walk(doc, "");
  return found;
}

export const labelOf = (type: string, path: string): string => {
  const hit = findField(type, path);
  if (!hit) return path === "phoneHref" ? "Lien d'appel du téléphone" : "Lien vers une fiche retirée";
  return path.endsWith(".enabled") ? `${hit.section.title}, affichage` : sectionsOf(type).length > 1 ? `${hit.section.title}, ${hit.field.label.toLowerCase().replace(/^espace events/, "Espace Events")}` : hit.field.label;
};

/** Ce qui compte pour une seule modification à l'écran : changer l'ordre d'une liste touche plusieurs fiches. */
export function groupDrafts<T extends Pick<Draft, "docType" | "path">>(drafts: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  drafts.forEach((d, i) => {
    const k = d.path === "order" ? `order:${d.docType}` : String(i);
    groups.set(k, [...(groups.get(k) ?? []), d]);
  });
  return [...groups.values()];
}

// ------------------------------------------------------------------------------------------------ mise en ligne

export interface DocPlan { docId: string; docType: string; docLabel: string; kind: "create" | "edit" | "delete"; changes: Change[] }
export interface Plan {
  docs: DocPlan[];
  /** Brouillons dont le contenu en ligne a changé depuis : rien ne part tant qu'il en reste. */
  conflicts: string[];
  mutations: Record<string, unknown>[];
}

/** Compare les brouillons au site, puis prépare une seule transaction. `all` contient aussi les brouillons du Studio (`drafts.…`). */
export function plan(all: readonly SiteDoc[], drafts: readonly Draft[]): Plan {
  const live = new Map(all.filter((d) => !d._id.includes(".")).map((d) => [d._id, d]));
  const studio = new Map(all.filter((d) => d._id.startsWith("drafts.")).map((d) => [d._id.slice(7), d]));
  const conflicts: string[] = [];
  const next = new Map<string, SiteDoc | null>();
  const info = new Map<string, { docType: string; docLabel: string }>();

  for (const d of drafts) {
    const now = live.get(d.docId);
    const [before, after] = [parse(d.before), parse(d.after)];
    info.set(d.docId, { docType: d.docType, docLabel: d.docLabel });
    if (d.path === "") {
      const at = now ? bare(now) : null;
      if (same(at, after)) continue;
      if (!same(at, before)) conflicts.push(d._id);
      else next.set(d.docId, after as SiteDoc | null);
      continue;
    }
    const current = getPath(now, d.path);
    if (now && same(current, after)) continue;
    if (!same(current, before) || (!now && !isSingleton(d.docType))) {
      conflicts.push(d._id);
      continue;
    }
    const base = next.get(d.docId) ?? now ?? ({ _id: d.docId, _type: d.docType } as SiteDoc);
    let doc = setPath(base, d.path, after, d.docType);
    if (d.docType === "siteSettings" && d.path === "phone") doc = setPath(doc, "phoneHref", after ? phoneLink(String(after)) : null);
    next.set(d.docId, doc);
  }

  // une fiche retirée disparaît aussi des pages qui la citent, sinon Sanity refuse de la supprimer
  const studioNext = new Map<string, SiteDoc>();
  for (const [gone] of [...next].filter(([, v]) => v === null)) {
    for (const [id, doc] of live) {
      const at = next.has(id) ? next.get(id) : doc;
      if (!at || id === gone) continue;
      const hits = detach(at, gone);
      if (!hits.length) continue;
      next.set(id, hits.reduce((x, h) => setPath(x, h.path, h.value), at));
      if (!info.has(id)) info.set(id, { docType: doc._type, docLabel: docName(doc) });
    }
    for (const [id, doc] of studio) {
      const at = studioNext.get(id) ?? doc;
      const hits = id === gone ? [] : detach(at, gone);
      if (hits.length) studioNext.set(id, hits.reduce((x, h) => setPath(x, h.path, h.value), at));
    }
  }

  const docs: DocPlan[] = [];
  const mutations: Record<string, unknown>[] = [];
  const removals: Record<string, unknown>[] = [];
  const creations: Record<string, unknown>[] = [];
  for (const [docId, doc] of next) {
    const now = live.get(docId);
    const meta = { docId, ...info.get(docId)! };
    if (doc === null) {
      docs.push({ ...meta, kind: "delete", changes: [{ path: "", label: "Fiche retirée", before: pack(now ? bare(now) : null), after: "null" }] });
      // le contrôle de version passe par une modification sans effet : une suppression n'en accepte pas
      removals.push({ patch: { id: docId, ifRevisionID: now?._rev, unset: ["hubRetrait"] } }, { delete: { id: docId } });
      if (studio.has(docId)) removals.push({ delete: { id: `drafts.${docId}` } });
      continue;
    }
    if (!now) {
      docs.push({ ...meta, kind: "create", changes: [{ path: "", label: isSingleton(meta.docType) ? "Premiers contenus de la page" : "Nouvelle fiche", before: "null", after: pack(doc) }] });
      creations.push({ create: doc });
      continue;
    }
    const paths = changedPaths(now, doc);
    if (!paths.length) continue;
    docs.push({ ...meta, kind: "edit", changes: paths.map((path) => ({ path, label: labelOf(meta.docType, path), before: pack(getPath(now, path)), after: pack(getPath(doc, path)) })) });
    mutations.push({ patch: { id: docId, ifRevisionID: now._rev, ...patchFor(now, doc, paths) } });
    // le Studio garde parfois un brouillon de la même page : il reçoit la modification, pour ne pas la défaire plus tard
    const draft = studio.get(docId);
    if (draft) {
      const at = studioNext.get(docId) ?? draft;
      const aligned = paths.filter((p) => same(getPath(draft, p), getPath(now, p)));
      studioNext.set(docId, aligned.reduce((x, p) => setPath(x, p, getPath(doc, p), meta.docType), at));
    }
  }
  for (const [id, doc] of studioNext) {
    const was = studio.get(id)!;
    if (next.get(id) === null || same(bare(was), bare(doc))) continue;
    mutations.push({ patch: { id: was._id, ifRevisionID: was._rev, ...patchFor(was, doc, changedPaths(was, doc)) } });
  }
  return { docs, conflicts, mutations: [...creations, ...mutations, ...removals] };
}

/** Les champs qui diffèrent, au plus près : on descend dans les objets, jamais dans les listes, les photos ni les boutons. */
function changedPaths(a: SiteDoc, b: SiteDoc): string[] {
  const out: string[] = [];
  const atom = (x: unknown) => !isBag(x) || "asset" in x || "_ref" in x || x._type === "cta" || x._type === "slug";
  const walk = (x: unknown, y: unknown, at: string) => {
    if (same(x, y)) return;
    if (at && ((atom(x) && x != null) || (atom(y) && y != null))) return void out.push(at);
    for (const k of new Set([...Object.keys(isBag(x) ? x : {}), ...Object.keys(isBag(y) ? y : {})])) if (!k.startsWith("_")) walk(isBag(x) ? x[k] : null, isBag(y) ? y[k] : null, at ? `${at}.${k}` : k);
  };
  walk(a, b, "");
  return out;
}

function patchFor(now: SiteDoc, doc: SiteDoc, paths: string[]): { set?: Bag; unset?: string[] } {
  const set: Bag = {};
  const unset: string[] = [];
  for (const path of paths) {
    const value = getPath(doc, path);
    if (value === null) {
      unset.push(path);
      continue;
    }
    // un objet absent est écrit en entier, avec son `_type`
    const keys = path.split(".");
    const missing = keys.findIndex((_, i) => !isBag(getPath(now, keys.slice(0, i + 1).join("."))));
    const at = missing < 0 ? path : keys.slice(0, Math.min(missing + 1, keys.length)).join(".");
    set[at] = getPath(doc, at);
  }
  return { ...(Object.keys(set).length ? { set } : {}), ...(unset.length ? { unset } : {}) };
}
