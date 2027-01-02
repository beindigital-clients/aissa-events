/** Ce que le hub propose de modifier correspond-il encore au site ? Un schéma ou un texte de repli modifié là-bas fait échouer ces tests. */
import { existsSync, writeFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { COLLECTIONS, findField, fullPath, PAGES, PROTECTED, sectionsOf, TYPES, type Field } from "../convex/model/siteFields";
import { fallbacks, limits, schemas, SITE, type SchemaField } from "./site-source";

// le hub peut vivre un jour sans le dossier du site à côté de lui
describe.skipIf(!existsSync(`${SITE}/sanity/schemas`))("correspondance avec le site", () => {
  const types = existsSync(`${SITE}/sanity/schemas`) ? schemas() : new Map<string, SchemaField>();
  const fieldsOf = (s: SchemaField | undefined): SchemaField[] => s?.fields ?? (s && types.has(s.type) ? (types.get(s.type)!.fields ?? []) : []);
  const at = (type: string, path: string): SchemaField | undefined => path.split(".").reduce<SchemaField | undefined>((s, k) => fieldsOf(s?.type === "array" ? s.of?.[0] : s).find((f) => f.name === k), types.get(type));
  const list = (s: SchemaField) => (s.options?.list ?? []).map((o) => (typeof o === "string" ? o : o.value)).sort();

  const SANITY: Record<Field["kind"], (s: SchemaField) => boolean> = {
    texte: (s) => ["string", "text", "email"].includes(s.type), titre: (s) => ["string", "text"].includes(s.type), long: (s) => ["text", "string"].includes(s.type),
    riche: (s) => s.type === "blockContent", photo: (s) => s.type === "imageWithAlt", photos: (s) => s.type === "array" && s.of!.some((o) => o.type === "imageWithAlt"),
    mots: (s) => s.type === "array" && s.of![0].type === "string", liste: (s) => s.type === "array" && (s.of![0].type === "object" || !!types.get(s.of![0].type)?.fields),
    choix: (s) => s.type === "string", cases: (s) => s.type === "array" && s.of![0].type === "string", oui: (s) => s.type === "boolean", nombre: (s) => s.type === "number",
    jour: (s) => s.type === "date" || s.type === "datetime", lien: (s) => s.type === "url", bouton: (s) => s.type === "cta", boutons: (s) => s.type === "array" && s.of![0].type === "cta",
    fiche: (s) => s.type === "reference", fiches: (s) => s.type === "array" && s.of![0].type === "reference",
  };
  const problems = (where: string, f: Field, s: SchemaField | undefined): string[] => {
    if (!s) return [`${where} n'existe plus`];
    if (!SANITY[f.kind](s)) return [`${where} : « ${f.kind} » ne convient pas à ${s.type}`];
    const out: string[] = [];
    const rule = limits(s);
    if (rule.required && !f.required && f.kind !== "oui") out.push(`${where} est obligatoire sur le site`);
    if (rule.max !== undefined && (f.max === undefined || f.max > rule.max)) out.push(`${where} : ${rule.max} au plus`);
    if (rule.min !== undefined && rule.min > 0 && (f.min ?? (f.required ? 1 : 0)) < rule.min && !(f.kind === "mots" && rule.min === 1)) out.push(`${where} : ${rule.min} au moins`);
    if ((s.type === "datetime") !== !!f.instant && f.kind === "jour") out.push(`${where} : jour ou instant`);
    if (f.kind === "choix" || f.kind === "cases") {
      const allowed = f.kind === "cases" ? list(s.options?.list ? s : s.of![0]) : list(s);
      const mine = f.options!.map((o) => o.value).sort();
      if (allowed.length && JSON.stringify(allowed) !== JSON.stringify(mine)) out.push(`${where} : choix ${allowed.join()} sur le site, ${mine.join()} ici`);
    }
    if (f.ref) {
      const to = s.type === "reference" ? s.to : s.of![0].to;
      if (![to].flat().some((t) => t?.type === f.ref)) out.push(`${where} ne mène pas à ${f.ref}`);
    }
    if (f.kind === "liste") {
      const item = s.of![0];
      const named = item.name ?? (item.type === "object" ? undefined : item.type);
      if (named !== f.itemType) out.push(`${where} : type d'élément ${named}`);
      for (const c of f.fields!) out.push(...problems(`${where}.${c.path}`, c, fieldsOf(item).find((x) => x.name === c.path)));
    }
    return out;
  };

  const docs = TYPES.filter((t) => t !== "category");
  test("chaque champ proposé existe, avec le bon genre et les mêmes limites", () => {
    expect(docs.flatMap((t) => sectionsOf(t).flatMap((s) => s.fields.flatMap((f) => problems(`${t}.${fullPath(s, f)}`, f, at(t, fullPath(s, f))))))).toEqual([]);
  });
  test("chaque partie porte le type attendu par Sanity", () => {
    expect(docs.flatMap((t) => sectionsOf(t).flatMap((s) => {
      if (!s.base) return [];
      const f = at(t, s.base);
      return [...(!f ? [`${t}.${s.base} n'existe plus`] : (f.type === "object" ? undefined : f.type) !== s.type ? [`${t}.${s.base} : ${f.type}`] : []), ...(s.toggle && !at(t, `${s.base}.enabled`) ? [`${t}.${s.base} ne se masque pas`] : [])];
    }))).toEqual([]);
  });
  test("un champ ajouté au site est décrit ici, ou rangé dans les champs protégés", () => {
    const shields = (t: string) => [...PROTECTED["*"], ...(PROTECTED[t] ?? [])];
    const covered = (t: string, path: string) => shields(t).some((p) => new RegExp(`^${p.replace(/[.\\+?^$()|[\]{}]/g, "\\$&").replace(/\*/g, "[^.]+")}(\\.|$)`).test(path));
    const missing: string[] = [];
    const visit = (t: string, s: SchemaField, path: string, known: readonly Field[] | null) => {
      if (covered(t, path)) return;
      const f = known ? known.find((x) => x.path === path.split(".").at(-1)) : findField(t, path)?.field;
      if (f) return void (f.kind === "liste" && fieldsOf(s.of![0]).forEach((c) => visit(t, c, `${path}.${c.name}`, f.fields!)));
      const inner = known || s.type === "array" ? [] : fieldsOf(s);
      if (!inner.length || types.get(s.type)?.type !== "object" && s.type !== "object") missing.push(`${t}.${path}`);
      else inner.forEach((c) => visit(t, c, `${path}.${c.name}`, null));
    };
    for (const t of TYPES) for (const f of fieldsOf(types.get(t))) visit(t, f, f.name, null);
    expect(missing).toEqual([]);
  });
  test("aucune protection ne vise un champ disparu", () => {
    expect(Object.entries(PROTECTED).flatMap(([t, paths]) => (t === "*" ? [] : paths.filter((p) => !at(t, p)).map((p) => `${t}.${p}`)))).toEqual([]);
  });
  test("les textes affichés par le site quand Sanity est vide sont à jour (UPDATE_SITE=1 pour les reprendre)", async () => {
    const now = fallbacks();
    if (process.env.UPDATE_SITE) {
      const rows = Object.entries(now).map(([t, o]) => `  ${t}: {\n${Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n  },`);
      writeFileSync(new URL("../convex/model/siteFallbacks.ts", import.meta.url), `/**\n * Textes que le site affiche quand Sanity n'a rien à cet endroit. Fichier produit depuis le code du site :\n * \`UPDATE_SITE=1 npx vitest run tests/site-schema.test.ts\`.\n */\nexport const FALLBACKS: Record<string, Record<string, unknown>> = {\n${rows.join("\n")}\n};\n`);
    }
    const { FALLBACKS } = await import("../convex/model/siteFallbacks");
    expect(FALLBACKS).toEqual(now);
    expect(Object.entries(FALLBACKS).flatMap(([t, o]) => Object.keys(o).filter((p) => !findField(t, p)).map((p) => `${t}.${p}`))).toEqual([]);
  });
  test("chaque page et chaque fiche a son adresse et des noms distincts", () => {
    expect(new Set(PAGES.map((p) => p.slug)).size).toBe(PAGES.length);
    for (const p of PAGES) expect(new Set(p.sections.map((s) => s.key)).size, p.slug).toBe(p.sections.length);
    for (const c of COLLECTIONS) expect(at(c.type, c.name), c.type).toBeTruthy();
  });
});
