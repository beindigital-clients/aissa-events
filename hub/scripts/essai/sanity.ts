/**
 * Faux Sanity et faux site public, en mémoire, pour l'essai et les tests : aucun contenu réel n'est lu ni modifié. Il répond aux seules
 * demandes que fait le hub (tout lire, une transaction, déposer une photo) avec les mêmes refus que Sanity : version dépassée,
 * identifiant déjà pris, fiche encore citée ailleurs.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const TOKEN = "essai";
export const SECRET = "essai";
type Bag = Record<string, unknown>;
type Doc = Bag & { _id: string; _type: string; _rev: string };
export interface Reply { status: number; type: string; body: string | Uint8Array }
const json = (status: number, value: unknown): Reply => ({ status, type: "application/json", body: JSON.stringify(value) });
const isBag = (x: unknown): x is Bag => !!x && typeof x === "object" && !Array.isArray(x);

// ------------------------------------------------------------------------------------------------ contenus de départ

const PHOTOS = ["01", "04", "07", "10", "14", "22"];
const photoId = (n: number) => `image-essai${PHOTOS[n % PHOTOS.length]}-1191x1684-webp`;

/** Les contenus de départ écrits par le site lui-même (`scripts/seed-*.ts` du dossier parent), plus deux articles. */
export async function startingDocs(): Promise<Bag[]> {
  const files = ["seed-data.ts", "seed-pages.ts"].map((f) => join(SITE, "scripts", f));
  if (!files.every((f) => existsSync(f))) return [];
  const mods = await Promise.all(files.map((f) => import(/* @vite-ignore */ pathToFileURL(f).href) as Promise<Bag>));
  const { IMAGE_CATALOG } = (await import(/* @vite-ignore */ pathToFileURL(join(SITE, "scripts", "image-catalog.ts")).href)) as { IMAGE_CATALOG: Record<string, { alt: string }> };
  const keys = Object.keys(IMAGE_CATALOG);
  const photos = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(photos);
    if (!isBag(x)) return x;
    if (typeof x.__imageKey === "string") return { ...(x._key ? { _key: x._key } : {}), _type: "imageWithAlt", asset: { _type: "reference", _ref: photoId(keys.indexOf(x.__imageKey)) }, alt: x.altOverride ?? IMAGE_CATALOG[x.__imageKey].alt };
    return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, photos(v)]));
  };
  const docs = mods.flatMap((m) => Object.values(m).flat()).filter((d): d is Bag => isBag(d) && typeof d._id === "string");
  const p = (key: string, text: string, o: Bag = {}) => ({ _type: "block", _key: key, style: "normal", markDefs: [], children: [{ _type: "span", _key: `${key}-1`, text, marks: [] }], ...o });
  const image = (n: number, alt: string) => ({ _type: "imageWithAlt", asset: { _type: "reference", _ref: photoId(n) }, alt });
  return [
    ...(photos(docs) as Bag[]),
    { _id: "category-conseils", _type: "category", title: "Conseils", slug: { _type: "slug", current: "conseils" } },
    { _id: "category-coulisses", _type: "category", title: "Coulisses", slug: { _type: "slug", current: "coulisses" } },
    {
      _id: "post-essai-1", _type: "post", title: "Bien choisir la date de son mariage", slug: { _type: "slug", current: "bien-choisir-la-date" },
      excerpt: "Saison, jour de la semaine, disponibilité des proches : les questions à se poser avant de réserver.", cover: image(2, "Table dressée pour un mariage"),
      category: { _type: "reference", _ref: "category-conseils" }, publishedAt: "2026-09-14T09:30:00.000Z", tags: ["mariage", "organisation"],
      body: [
        p("a1", "La date décide de presque tout le reste : le lieu, le budget, les invités présents."),
        p("a2", "Commencez par la saison", { style: "h2" }),
        { ...p("a3", ""), markDefs: [{ _key: "l1", _type: "link", href: "https://example.com/meteo" }], children: [{ _type: "span", _key: "a3-1", text: "De mai à septembre, les samedis partent ", marks: [] }, { _type: "span", _key: "a3-2", text: "un an à l'avance", marks: ["strong"] }, { _type: "span", _key: "a3-3", text: ". Gardez un œil sur ", marks: [] }, { _type: "span", _key: "a3-4", text: "la météo des années passées", marks: ["l1"] }, { _type: "span", _key: "a3-5", text: ".", marks: [] }] },
        { ...image(3, "Salle décorée de ballons"), _key: "a4" },
        p("a5", "Demandez à vos proches leurs dates impossibles", { listItem: "bullet", level: 1 }),
        p("a6", "Vérifiez les vacances scolaires", { listItem: "bullet", level: 1 }),
      ],
    },
    {
      _id: "post-essai-2", _type: "post", title: "Les coulisses d'un jour de réception", slug: { _type: "slug", current: "coulisses-jour-de-reception" }, excerpt: "De l'ouverture des portes au dernier rangement, le déroulé d'une journée à l'Espace Events.",
      cover: image(1, "Mange-debout nappés de blanc"), category: { _type: "reference", _ref: "category-coulisses" }, publishedAt: "2026-06-02T08:00:00.000Z", body: [p("b1", "Tout commence à huit heures, avec les tables et la lumière.")],
    },
  ];
}

// ------------------------------------------------------------------------------------------------ Sanity

const refs = (x: unknown, out: string[] = []): string[] => {
  if (Array.isArray(x)) x.forEach((i) => refs(i, out));
  else if (isBag(x)) {
    if (typeof x._ref === "string") out.push(x._ref);
    Object.values(x).forEach((v) => refs(v, out));
  }
  return out;
};
const write = (doc: Bag, path: string, value: unknown) => {
  const keys = path.split(".");
  let at = doc;
  for (const k of keys.slice(0, -1)) {
    if (!isBag(at[k])) {
      if (value === undefined) return;
      at[k] = {};
    }
    at = at[k] as Bag;
  }
  if (value === undefined) delete at[keys.at(-1)!];
  else at[keys.at(-1)!] = value;
};
class Refusal extends Error { constructor(readonly status: number, message: string) { super(message); } }

/** Largeur et hauteur lues dans l'en-tête du fichier, comme le fait Sanity pour nommer une image. */
function sizeOf(b: Uint8Array): { w: number; h: number; ext: string } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] === 0x89) return { w: v.getUint32(16), h: v.getUint32(20), ext: "png" };
  if (b[0] === 0xff)
    for (let i = 2; i < b.length - 9; i += 2 + v.getUint16(i + 2)) if (b[i] === 0xff && b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) return { h: v.getUint16(i + 5), w: v.getUint16(i + 7), ext: "jpg" };
  return null;
}

export type Mode = "ok" | "absent" | "panne";

export function createFakeSanity(start: Bag[]) {
  let docs = new Map<string, Doc>();
  let online = new Map<string, Doc>();
  const files = new Map<string, Uint8Array>();
  let rev = 0;
  let mode: Mode = "ok";
  const calls = { write: 0, revalidate: 0 };
  const reset = () => {
    docs = new Map(start.map((d) => [String(d._id), { ...structuredClone(d), _rev: `r${++rev}`, _createdAt: "2026-01-01T00:00:00Z", _updatedAt: "2026-01-01T00:00:00Z" } as unknown as Doc]));
    online = new Map(docs);
    calls.write = calls.revalidate = 0;
    setMode("ok");
  };
  const setMode = (m: Mode) => {
    mode = m;
    if (m === "absent") delete process.env.SANITY_WRITE_TOKEN;
    else process.env.SANITY_WRITE_TOKEN = TOKEN;
  };
  const transact = (mutations: Record<string, Bag>[]) => {
    const next = new Map(docs);
    const stamp = `r${++rev}`;
    for (const m of mutations) {
      const [kind, arg] = Object.entries(m)[0];
      const id = String(kind.startsWith("create") ? arg._id : arg.id);
      const was = next.get(id);
      if (kind === "create") {
        if (was) throw new Refusal(409, `Document by ID "${id}" already exists`);
        next.set(id, { ...structuredClone(arg), _rev: stamp, _createdAt: new Date().toISOString(), _updatedAt: new Date().toISOString() } as unknown as Doc);
      } else if (kind === "delete") next.delete(id);
      else if (kind === "patch") {
        if (!was) throw new Refusal(409, `The document with the ID "${id}" was not found`);
        // dans une même transaction, la version comparée reste celle d'avant
        if (arg.ifRevisionID !== undefined && docs.get(id)?._rev !== arg.ifRevisionID) throw new Refusal(409, `Document "${id}" has unexpected revision ID`);
        const doc = structuredClone(was);
        for (const path of (arg.unset as string[] | undefined) ?? []) write(doc, path, undefined);
        for (const [path, value] of Object.entries((arg.set as Bag | undefined) ?? {})) write(doc, path, value);
        next.set(id, { ...doc, _rev: stamp, _updatedAt: new Date().toISOString() });
      } else throw new Refusal(400, `Unknown mutation ${kind}`);
    }
    for (const d of next.values()) for (const r of refs(d)) if (!r.startsWith("image-") && !next.has(r) && docs.has(r)) throw new Refusal(409, `Document "${r}" cannot be deleted as there are references to it from "${d._id}"`);
    docs = next;
  };

  async function handle(method: string, path: string, auth: string | undefined, body: Uint8Array, type = ""): Promise<Reply> {
    const text = () => new TextDecoder().decode(body);
    if (path === "/__mode") {
      setMode((JSON.parse(text()) as { mode: Mode }).mode);
      return json(200, { ok: true });
    }
    const cdn = path.match(/^\/images\/[^/]+\/[^/]+\/([\w-]+)\.(\w+)/);
    if (cdn) {
      const own = files.get(cdn[1]);
      const page = cdn[1].match(/^essai(\d+)-/)?.[1];
      const file = page ? join(SITE, `public/images/catalogue-2026/sources/page-${page}.webp`) : "";
      if (!own && !(page && existsSync(file))) return json(404, {});
      return { status: 200, type: `image/${cdn[2] === "jpg" ? "jpeg" : cdn[2]}`, body: own ?? new Uint8Array(readFileSync(file)) };
    }
    if (mode === "panne") return json(503, { error: "Service unavailable" });
    if (auth !== `Bearer ${TOKEN}`) return json(401, { error: "Unauthorized" });
    if (method === "POST" && path.includes("/data/query/")) {
      const { query, params } = JSON.parse(text()) as { query: string; params: { types: string[] } };
      if (query !== "*[_type in $types]") return json(400, { error: "Requête inconnue du faux Sanity." });
      return json(200, { result: [...docs.values()].filter((d) => params.types.includes(d._type)) });
    }
    if (method === "POST" && path.includes("/data/mutate/")) {
      try {
        calls.write++;
        transact((JSON.parse(text()) as { mutations: Record<string, Bag>[] }).mutations);
        return json(200, { transactionId: `t${rev}` });
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        return json(e.status, { error: { description: e.message, type: "mutationError" } });
      }
    }
    if (method === "POST" && path.includes("/assets/images/")) {
      const size = type.startsWith("image/") ? sizeOf(body) : null;
      if (!size) return json(400, { error: "Invalid image" });
      const name = `depot${files.size + 1}-${size.w}x${size.h}`;
      files.set(name, body);
      return json(200, { document: { _id: `image-${name}-${size.ext}`, _type: "sanity.imageAsset" } });
    }
    return json(404, { error: "Adresse inconnue du faux Sanity." });
  }

  /** Le faux site garde ses pages en mémoire, comme le vrai : sans `/api/revalidate`, il montre encore l'ancien contenu. */
  function site(method: string, path: string, auth: string | undefined): Reply {
    if (path === "/api/revalidate") {
      if (method !== "POST" || auth !== `Bearer ${SECRET}`) return json(401, { ok: false });
      calls.revalidate++;
      online = new Map(docs);
      return json(200, { ok: true });
    }
    const PAGES: Record<string, string> = { "/": "homePage", "/mariage": "mariagePage", "/entreprises": "evenementPage", "/espace-events": "espaceEventsPage", "/realisations": "realisationsPage", "/blog": "blogPage", "/mentions-legales": "mentionsLegales", "/politique-confidentialite": "politiqueConfidentialite" };
    const clean = path.replace(/\/+$/, "") || "/";
    const slug = clean.match(/^\/(?:blog|realisations)\/(.+)$/)?.[1];
    const doc = slug ? [...online.values()].find((d) => isBag(d.slug) && d.slug.current === slug) : online.get(PAGES[clean] ?? "");
    if (!doc && !PAGES[clean]) return { status: 404, type: "text/html; charset=utf-8", body: "<h1>Page introuvable</h1>" };
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/'/g, "&#x27;");
    const lines: string[] = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (!isBag(x)) return;
      if (x._type === "block") return void lines.push(`<p>${(x.children as Bag[]).map((c) => esc(String(c.text ?? ""))).join("")}</p>`);
      if (typeof x._ref === "string") return online.has(x._ref) ? walk(online.get(x._ref)) : undefined;
      for (const [k, v] of Object.entries(x)) {
        if (k.startsWith("_") || k === "type" || k === "slug") continue;
        if (typeof v === "string") lines.push(`<p>${esc(v).split(/(\s+)/).map((w) => (w.trim() ? `<span>${w.replace(/_/g, "")}</span>` : w.includes("\n") ? "<br>" : w)).join("")}</p>`);
        else walk(v);
      }
    };
    walk(doc);
    walk(online.get("siteSettings"));
    return { status: 200, type: "text/html; charset=utf-8", body: `<!doctype html><html lang="fr"><title>Faux site d'essai</title><body style="font:16px/1.5 Georgia,serif;max-width:44rem;margin:2rem auto;padding:0 1rem"><p style="color:#666">Faux site d'essai : il montre les textes de la page, sans la mise en page du vrai site.</p>${lines.join("\n")}</body></html>` };
  }

  reset();
  return { handle, site, reset, setMode, calls, get docs() { return docs; }, mutate: transact };
}
export type FakeSanity = ReturnType<typeof createFakeSanity>;

/** Ce que le serveur d'essai ajoute à l'environnement des fonctions. */
export const sanityEnv = (origin: string): Record<string, string> => ({ SANITY_PROJECT_ID: "essai", SANITY_DATASET: "essai", SANITY_WRITE_TOKEN: TOKEN, SANITY_API_URL: `${origin}/__sanity`, SITE_URL: `${origin}/__site`, SITE_REVALIDATE_SECRET: SECRET });
