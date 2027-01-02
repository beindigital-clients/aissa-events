/** Lecture du code du site public (dossier parent) : ses schémas Sanity, et les textes qu'il affiche quand Sanity est vide. */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

export const SITE = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const source = (file: string) => readFileSync(join(SITE, file), "utf8");
const compile = (code: string) => ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;

// ------------------------------------------------------------------------------------------------ schémas

export interface Limits { required?: boolean; min?: number; max?: number }
type Rule = Record<string, (...a: unknown[]) => Rule>;
export interface SchemaField { name: string; type: string; fields?: SchemaField[]; of?: SchemaField[]; to?: { type: string }[] | { type: string }; options?: { list?: (string | { value: string })[] }; validation?: (r: Rule) => unknown }

/** Exécute un fichier de schéma avec un faux module « sanity » : aucune dépendance du site n'est nécessaire. */
function load(file: string, cache = new Map<string, Record<string, unknown>>()): Record<string, unknown> {
  const path = [`${file}.ts`, `${file}.tsx`, join(file, "index.ts")].find((p) => ts.sys.fileExists(join(SITE, p)));
  if (!path) throw new Error(`Schéma introuvable : ${file}`);
  if (cache.has(path)) return cache.get(path)!;
  const exports: Record<string, unknown> = {};
  cache.set(path, exports);
  const same = (x: unknown) => x;
  const need = (name: string): unknown => (name.startsWith(".") ? load(join(dirname(path), name), cache) : name === "sanity" ? { defineType: same, defineField: same, defineArrayMember: same } : { createElement: () => null });
  new Function("exports", "require", compile(source(path)))(exports, need);
  return exports;
}
export const schemas = (): Map<string, SchemaField> => new Map((load("sanity/schemas").schemaTypes as SchemaField[]).map((s) => [s.name, s]));

/** Les règles qui bloquent. Une règle qui avertit seulement ne compte pas. */
export function limits(field: SchemaField): Limits {
  const rules: (Limits & { soft?: boolean })[] = [];
  const make = (): Rule => {
    const own: Limits & { soft?: boolean } = {};
    rules.push(own);
    const rule: Rule = new Proxy({} as Rule, {
      get: (_, k: string) => (...a: unknown[]) => {
        if (k === "required") own.required = true;
        else if (k === "min") own.min = Number(a[0]);
        else if (k === "max") own.max = Number(a[0]);
        else if (k === "length") own.min = own.max = Number(a[0]);
        else if (k === "warning") own.soft = true;
        return rule;
      },
    });
    return rule;
  };
  const start: Rule = new Proxy({} as Rule, { get: (_, k: string) => (...a: unknown[]) => make()[k](...a) });
  field.validation?.(start);
  return Object.assign({}, ...rules.filter((r) => !r.soft)) as Limits;
}

// ------------------------------------------------------------------------------------------------ textes de repli

/** La valeur d'une constante déclarée dans un fichier du site. */
function constant(file: string, name: string): unknown {
  const ast = ts.createSourceFile(file, source(file), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  for (const s of ast.statements) {
    if (!ts.isVariableStatement(s)) continue;
    for (const d of s.declarationList.declarations)
      if (d.name.getText(ast) === name && d.initializer) return new Function("buildContactUrl", compile(`return (${d.initializer.getText(ast)})`).replace(/^"use strict";\s*/, ""))(() => "/#contact");
  }
  throw new Error(`${name} n'existe plus dans ${file}.`);
}
/** Un texte écrit directement dans le code : on vérifie seulement qu'il y est encore. */
function inline(file: string, text: string): string {
  if (!source(file).includes(text)) throw new Error(`« ${text} » n'est plus dans ${file}.`);
  return text;
}

type Item = Record<string, unknown>;
const button = (c: Item): Item => {
  const href = String(c.href);
  const to = href === "/#contact" ? { type: "form" } : href.startsWith("#") ? { type: "anchor", anchor: href.slice(1) } : href.startsWith("/") ? { type: "internal", internalPath: href } : { type: "external", externalUrl: href };
  return { _type: "cta", label: c.label, ...to, variant: c.variant ?? "primary" };
};
const keyed = (list: Item[], keep: string[]): Item[] => list.map((x, i) => ({ _key: `repli-${i + 1}`, ...Object.fromEntries(keep.filter((k) => x[k] !== undefined).map((k) => [k, k === "cta" ? button(x[k] as Item) : x[k]])) }));
const buttons = (list: Item[]): Item[] => list.map((c, i) => ({ _key: `repli-${i + 1}`, ...button(c) }));
const blocks = (list: string[]): Item[] => list.map((text, i) => ({ _type: "block", _key: `repli-${i + 1}`, style: "normal", markDefs: [], children: [{ _type: "span", _key: `repli-${i + 1}-1`, text, marks: [] }] }));

export function fallbacks(): Record<string, Record<string, unknown>> {
  const wedding = (file: string, base: string, names: string[]) => Object.fromEntries(names.map((n) => [`${base}.${n}`, constant(`components/mariage/${file}.tsx`, `FALLBACK_${n.replace(/[A-Z]/g, "_$&").toUpperCase()}`)]));
  const items = (file: string, keep: string[]) => keyed(constant(`components/mariage/${file}.tsx`, "FALLBACK_ITEMS") as Item[], keep);
  const head = ["eyebrow", "title", "intro"];
  const [pro, home, defaults] = ["components/home/pro-contact-form.tsx", "components/home/particulier-contact-form.tsx", "components/home/contact-defaults.ts"];
  const section = "components/home/contact-section.tsx";
  const thanks = constant(defaults, "DEFAULT_SUCCESS_TITLE");
  return {
    homePage: {
      "contact.audienceParticulierLabel": inline(section, "Particulier"), "contact.audienceProLabel": inline(section, "Professionnel"),
      "contact.formSubmitLabel": inline(home, "Envoyer mon projet"), "contact.formSuccessTitle": thanks, "contact.formSuccessMessage": constant(defaults, "DEFAULT_PARTICULIER_SUCCESS_MESSAGE"),
      "contact.proFormSubmitLabel": inline(pro, "Demander une étude"), "contact.proFormSuccessTitle": thanks, "contact.proFormSuccessMessage": constant(defaults, "DEFAULT_PRO_SUCCESS_MESSAGE"),
      "contact.proEventTypes": constant(pro, "DEFAULT_EVENT_TYPES"), "contact.proBudgetRanges": constant(pro, "DEFAULT_BUDGET_RANGES"),
    },
    mariagePage: {
      ...wedding("hero", "hero", ["eyebrow", "title", "subtitle"]), "hero.ctas": buttons(constant("components/mariage/hero.tsx", "FALLBACK_CTAS") as Item[]),
      "trustBar.items": items("trust-bar", ["value", "label"]),
      ...wedding("intro", "intro", ["eyebrow", "title"]), "intro.body": blocks(constant("components/mariage/intro.tsx", "FALLBACK_PARAGRAPHS") as string[]),
      ...wedding("ceremonies", "ceremonies", head), "ceremonies.items": items("ceremonies", ["title", "description", "highlights"]),
      ...wedding("packs", "packs", head),
      ...wedding("lieux", "lieux", head), "lieux.items": items("lieux", ["title", "description", "highlights", "cta"]),
      ...wedding("themes", "themes", head), "themes.items": items("themes", ["name", "description", "tags"]),
      ...wedding("alacarte", "alacarte", [...head, "footerNote"]),
      ...wedding("timeline", "timeline", head), "timeline.items": items("timeline", ["title", "when", "description"]),
      ...wedding("conditions", "conditions", [...head, "footnote"]), "conditions.items": items("conditions", ["title", "description"]),
      ...wedding("faq", "faq", ["eyebrow", "title"]),
      ...wedding("cta-final", "finalCta", ["title", "description"]), "finalCta.ctas": buttons(constant("components/mariage/cta-final.tsx", "FALLBACK_CTAS") as Item[]),
      ...wedding("sticky-cta", "stickyCta", ["label", "subLabel"]), "stickyCta.cta": button(constant("components/mariage/sticky-cta.tsx", "FALLBACK_CTA") as Item),
    },
    realisationsPage: { galleryTitle: inline("components/realisations/gallery.tsx", "Nos réalisations") },
    blogPage: {
      title: inline("app/(site)/blog/page.tsx", "Inspirations & conseils"),
      intro: inline("app/(site)/blog/page.tsx", "Inspirations, coulisses, conseils pratiques. Le journal d'Aïssa Events pour celles et ceux qui préparent un événement qui leur ressemble."),
      "articleCta.title": constant("components/blog/article-cta.tsx", "FALLBACK_TITLE"), "articleCta.description": constant("components/blog/article-cta.tsx", "FALLBACK_DESCRIPTION"),
    },
    siteSettings: { footerContactTitle: inline("components/site/footer.tsx", "Contact"), footerCopyright: inline("components/site/footer.tsx", "© 2026 Aïssa Events · Tous droits réservés") },
    mentionsLegales: { title: constant("app/(site)/mentions-legales/page.tsx", "FALLBACK_TITLE") },
    politiqueConfidentialite: { title: constant("app/(site)/politique-confidentialite/page.tsx", "FALLBACK_TITLE") },
  };
}
