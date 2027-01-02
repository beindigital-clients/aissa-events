/** Mon site : du brouillon à la mise en ligne, sur un faux Sanity en mémoire. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { FALLBACKS } from "../convex/model/siteFallbacks";
import { findField, sectionsOf, type Field } from "../convex/model/siteFields";
import { bare, cleanField, cropTo, getPath, groupDrafts, overlay, same, setPath, slugify, type SiteDoc } from "../convex/model/siteModel";
import { blocksToTitle, checkRich, fromTree, plainText, safeHref, titleToBlocks, toTree, type Block, type Node } from "../convex/model/siteRich";
import { showsText } from "../convex/model/siteSanity";
import { createFakeSanity, sanityEnv, startingDocs, type FakeSanity } from "../scripts/essai/sanity";
import { hub } from "./support";

const start = await startingDocs();
const ORIGIN = "http://127.0.0.1:9";
let fake: FakeSanity;
beforeEach(() => {
  for (const [k, v] of Object.entries(sanityEnv(ORIGIN))) vi.stubEnv(k, v);
  fake = createFakeSanity(start);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url);
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    const body = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : new TextEncoder().encode(String(init.body ?? ""));
    const type = (init.headers as Record<string, string> | undefined)?.["Content-Type"];
    const r = pathname.startsWith("/__site") ? fake.site(init.method ?? "GET", pathname.slice(7) || "/", auth) : await fake.handle(init.method ?? "GET", pathname.slice(9), auth, body, type);
    return new Response(r.body as BodyInit, { status: r.status, headers: { "Content-Type": r.type } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const doc = (id: string) => fake.docs.get(id) as SiteDoc | undefined;
const J = JSON.stringify;

async function open() {
  const h = await hub(false);
  const site = h.me;
  const save = (docType: string, docId: string, path: string, after: unknown) => site.mutation(api.site.save, { docId, docType, docLabel: docType, changes: [{ path, before: J(getPath(doc(docId), path)), after: J(after) }] });
  const drafts = () => site.query(api.site.drafts, {});
  const publish = async () => site.action(api.site.publish, { drafts: (await drafts()).map((d) => ({ id: d._id, updatedAt: d.updatedAt })) });
  const crew = await h.t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Camille", email: "camille@example.com", role: "equipe" });
    const sid = await ctx.db.insert("authSessions", { userId, tokenHash: "x", createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 1e7 });
    return { userId, sid };
  });
  return { ...h, site, save, drafts, publish, camille: h.t.withIdentity({ subject: crew.userId, sid: crew.sid }) };
}

describe("texte mis en forme", () => {
  const body = () => structuredClone((start.find((d) => d._id === "post-essai-1") as unknown as { body: Block[] }).body);
  const all = start.flatMap((d) => sectionsOf(String(d._type)).flatMap((s) => s.fields.filter((f) => f.kind === "riche").map((f) => getPath(d, s.base ? `${s.base}.${f.path}` : f.path)))).filter(Array.isArray) as Block[][];
  test("ouvrir puis enregistrer sans rien toucher rend exactement les mêmes blocs", () => {
    expect(all.length).toBeGreaterThan(8);
    for (const b of all) expect(fromTree(toTree(b), b)).toEqual(b);
  });
  test("modifier un paragraphe garde les autres, la photo et le lien", () => {
    const b = body();
    const tree = toTree(b);
    (tree[0].children as string[])[0] = "Nouvelle phrase.";
    const out = fromTree(tree, b);
    expect(out[0]).toMatchObject({ _key: "a1", children: [{ text: "Nouvelle phrase." }] });
    expect(out.slice(1)).toEqual(b.slice(1));
    expect(checkRich(out, b)).toBe(out);
  });
  test("un texte ajouté avec mise en forme devient du Portable Text correct", () => {
    const tree: Node[] = [{ tag: "h2", children: ["Titre"] }, { tag: "p", children: ["Un ", { tag: "b", children: ["mot"] }, { tag: "a", attrs: { href: "www.exemple.fr" }, children: [" lié"] }] }, { tag: "ul", children: [{ tag: "li", children: ["Un"] }] }];
    const out = fromTree(tree, []);
    expect(out.map((b) => [b.style, b.listItem])).toEqual([["h2", undefined], ["normal", undefined], ["normal", "bullet"]]);
    expect(out[1].markDefs).toMatchObject([{ _type: "link", href: "https://www.exemple.fr" }]);
    expect(checkRich(out, [])).toBe(out);
    expect(plainText(out)).toBe("Titre\nUn mot lié\nUn");
  });
  test("un titre garde ses lignes et ses mots en italique", () => {
    const titles = [...start, ...Object.entries(FALLBACKS).map(([_type, o]) => Object.entries(o).reduce((d, [k, v]) => setPath(d, k, v), { _type } as Record<string, unknown>))].flatMap((d) => sectionsOf(String(d._type)).flatMap((s) => s.fields.filter((f) => f.kind === "titre").map((f) => getPath(d, s.base ? `${s.base}.${f.path}` : f.path)))).filter((t): t is string => typeof t === "string");
    expect(titles.length).toBeGreaterThan(30);
    for (const t of titles) {
      const b = titleToBlocks(t);
      expect(blocksToTitle(fromTree(toTree(b), b))).toBe(t);
    }
    expect(blocksToTitle(fromTree([{ tag: "p", children: ["Un ", { tag: "i", children: ["mot "] }, "ici"] }], []))).toBe("Un _mot_ ici");
  });
  test("un lien dangereux, un bloc inventé ou un style inconnu sont refusés", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("//ailleurs.example")).toBeNull();
    const ok = { _type: "block", _key: "k", style: "normal", markDefs: [], children: [{ _type: "span", text: "x", marks: [] }] };
    expect(checkRich([{ _type: "html", _key: "k", code: "<script>" }], [])).toBeNull();
    expect(checkRich([{ ...ok, style: "h7" }], [])).toBeNull();
    expect(checkRich([{ ...ok, markDefs: [{ _key: "l", _type: "link", href: "javascript:x" }] }], [])).toBeNull();
  });
});

describe("contrôle d'une saisie", () => {
  const field = (type: string, path: string): Field => findField(type, path)!.field;
  test("tout le contenu de départ passe le contrôle sans changer", () => {
    const changed = start.flatMap((d) => sectionsOf(String(d._type)).flatMap((s) => s.fields.flatMap((f) => {
      const path = s.base ? `${s.base}.${f.path}` : f.path;
      const v = getPath(d, path);
      if (v === null) return [];
      try {
        return same(cleanField(f, v, v), v) ? [] : [`${d._id} ${path}`];
      } catch (e) {
        return [`${d._id} ${path} ${String((e as { data?: string }).data ?? e)}`];
      }
    })));
    // ces éléments n'ont pas de `_type` dans les contenus de départ : l'enregistrement le complète
    expect(changed).toEqual(["evenementPage budget.items"]);
  });
  test("une photo demande une description, un texte vide retire le champ, un titre obligatoire reste", () => {
    const ref = { asset: { _type: "reference", _ref: "image-abc-800x600-jpg" } };
    expect(() => cleanField(field("homePage", "hero.image"), { ...ref, alt: " " }, null)).toThrow(/décrivez la photo/);
    expect(cleanField(field("homePage", "hero.image"), { ...ref, alt: "Une arche" }, null)).toEqual({ _type: "imageWithAlt", ...ref, alt: "Une arche" });
    expect(cleanField(field("homePage", "hero.subtitle"), "  ", "avant")).toBeNull();
    expect(() => cleanField(field("homePage", "hero.title"), "", "avant")).toThrow(/Remplissez/);
  });
  test("une liste garde ce que le hub ne montre pas, et refuse trop d'éléments", () => {
    const items = field("mariagePage", "themes.items");
    const was = [{ _key: "a", name: "Chic", accentColor: "sage" }];
    expect(cleanField(items, [{ _key: "a", name: "Chic & doré" }, { name: "Bohème" }], was)).toMatchObject([{ _key: "a", name: "Chic & doré", accentColor: "sage" }, { name: "Bohème" }]);
    expect(() => cleanField(items, Array.from({ length: 9 }, (_, i) => ({ name: `T${i}` })), [])).toThrow(/8 au maximum/);
  });
  test("le cadre d'une photo reste dans l'image", () => {
    expect(cropTo({ w: 1000, h: 500 }, 1, 0.5)).toEqual({ left: 0.25, right: 0.25, top: 0, bottom: 0 });
    expect(cropTo({ w: 500, h: 1000 }, 1, 0)).toEqual({ left: 0, right: 0, top: 0, bottom: 0.5 });
  });
  test("une partie absente est créée avec le type attendu par Sanity", () => {
    expect(setPath({ _type: "mariagePage" }, "hero.title", "Titre")).toEqual({ _type: "mariagePage", hero: { _type: "heroSection", title: "Titre" } });
    expect(slugify("L'été à Émerainville : œuvre n° 1 !")).toBe("l-ete-a-emerainville-oeuvre-n-1");
  });
  test("la vérification retrouve un titre découpé mot par mot", () => {
    expect(showsText("<h1><span>L&#x27;été</span> <span><em>ici.</em></span></h1>", "L'été\n_ici._")).toBe(true);
    expect(showsText("<script>L'été</script>", "L'été")).toBe(false);
  });
});

describe("mise en ligne", () => {
  test("un texte préparé n'apparaît en ligne qu'après la mise en ligne, avec l'historique et la vérification", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Vos fêtes à _votre image._");
    expect(getPath(doc("homePage"), "hero.title")).not.toContain("fêtes");
    expect(await h.publish()).toEqual({ state: "fait", count: 1, path: "/", seen: "vu" });
    expect(getPath(doc("homePage"), "hero.title")).toBe("Vos fêtes à _votre image._");
    expect(fake.calls).toEqual({ write: 1, revalidate: 1 });
    expect(await h.drafts()).toEqual([]);
    expect((await h.site.query(api.site.history, {}))[0]).toMatchObject({ docId: "homePage", by: "Aïssa", changes: [{ path: "hero.title" }] });
  });
  test("revenir au texte en ligne efface le brouillon ; annuler aussi", async () => {
    const h = await open();
    const now = getPath(doc("homePage"), "hero.subtitle");
    const { undoId } = await h.save("homePage", "homePage", "hero.subtitle", "Autre");
    await h.site.mutation(api.undo.run, { undoId: undoId! });
    expect(await h.drafts()).toEqual([]);
    await h.save("homePage", "homePage", "hero.subtitle", "Autre");
    await h.save("homePage", "homePage", "hero.subtitle", now);
    expect(await h.drafts()).toEqual([]);
  });
  test("un membre de l'équipe prépare, mais ne met pas en ligne", async () => {
    const h = await open();
    await h.camille.mutation(api.site.save, { docId: "homePage", docType: "homePage", docLabel: "Accueil", changes: [{ path: "hero.title", before: J(getPath(doc("homePage"), "hero.title")), after: J("Préparé par Camille") }] });
    const rows = (await h.camille.query(api.site.drafts, {})).map((d) => ({ id: d._id, updatedAt: d.updatedAt }));
    await expect(h.camille.action(api.site.publish, { drafts: rows })).rejects.toThrow(/administre/);
    expect(fake.calls.write).toBe(0);
  });
  test("un contenu changé entre-temps bloque tout, puis « garder ma version » débloque", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Ma version");
    await h.save("mariagePage", "mariagePage", "hero.eyebrow", "Autre changement");
    fake.mutate([{ patch: { id: "homePage", set: { "hero.title": "Version du Studio" } } }]);
    expect(await h.publish()).toEqual({ state: "conflit" });
    expect(getPath(doc("mariagePage"), "hero.eyebrow")).not.toBe("Autre changement");
    const mine = (await h.drafts()).find((d) => d.docId === "homePage")!;
    await h.site.mutation(api.site.keepMine, { id: mine._id, before: J("Version du Studio") });
    expect(await h.publish()).toMatchObject({ state: "fait", count: 2 });
    expect(getPath(doc("homePage"), "hero.title")).toBe("Ma version");
  });
  test("un changement à la dernière seconde n'est pas écrasé", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Ma version");
    const normal = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/data/mutate/")) fake.mutate([{ patch: { id: "homePage", set: { "hero.title": "Juste avant" } } }]);
      return normal(url, init);
    });
    expect(await h.publish()).toEqual({ state: "conflit" });
    expect(getPath(doc("homePage"), "hero.title")).toBe("Juste avant");
    expect(await h.drafts()).toHaveLength(1);
  });
  test("une réponse perdue après l'écriture ne fait pas croire à un échec", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Ma version");
    const normal = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const r = await normal(url, init);
      if (url.includes("/data/mutate/")) throw new Error("coupure");
      return r;
    });
    expect(await h.publish()).toMatchObject({ state: "fait" });
    expect(await h.drafts()).toEqual([]);
  });
  test("une panne laisse les brouillons en place et le dit", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Ma version");
    fake.setMode("panne");
    await expect(h.publish()).rejects.toThrow(/réessayez/);
    expect(await h.drafts()).toHaveLength(1);
  });
  test("une modification faite après la relecture attend la fois suivante", async () => {
    const h = await open();
    await h.save("homePage", "homePage", "hero.title", "Un");
    const rows = (await h.drafts()).map((d) => ({ id: d._id, updatedAt: d.updatedAt - 1 }));
    await expect(h.site.action(api.site.publish, { drafts: rows })).rejects.toThrow(/Relisez/);
  });
  test("une page absente de Sanity est créée avec le bon identifiant et le bon type", async () => {
    const h = await open();
    fake.mutate([{ delete: { id: "mariagePage" } }]);
    await h.save("mariagePage", "mariagePage", "hero.title", "Le grand jour");
    await h.publish();
    expect(doc("mariagePage")).toMatchObject({ _id: "mariagePage", _type: "mariagePage", hero: { _type: "heroSection", title: "Le grand jour" } });
    // les textes affichés par défaut peuvent tous être enregistrés
    const refused = Object.entries(FALLBACKS).flatMap(([type, o]) => Object.entries(o).filter(([path, v]) => cleanField(findField(type, path)!.field, v, null) === null).map(([p]) => p));
    expect(refused).toEqual([]);
  });
  test("le lien d'appel suit le numéro de téléphone", async () => {
    const h = await open();
    await h.save("siteSettings", "siteSettings", "phone", "01 99 00 12 34");
    await h.publish();
    expect(doc("siteSettings")).toMatchObject({ phone: "01 99 00 12 34", phoneHref: "+33199001234" });
  });
  test("le brouillon ouvert dans le Studio reçoit la modification", async () => {
    const h = await open();
    fake.mutate([{ create: { ...bare(doc("homePage")!), _id: "drafts.homePage", marquee: { items: ["en cours"] } } }]);
    await h.save("homePage", "homePage", "hero.title", "Nouveau");
    await h.publish();
    expect(getPath(doc("drafts.homePage"), "hero.title")).toBe("Nouveau");
    expect(getPath(doc("drafts.homePage"), "marquee.items")).toEqual(["en cours"]);
  });
});

describe("listes", () => {
  const review = [{ path: "authorName", value: J("Nadia & Karim") }, { path: "quote", value: J("Une soirée parfaite du début à la fin, merci encore.") }, { path: "rating", value: J(5) }];
  test("un avis ajouté, modifié avant la mise en ligne, puis publié", async () => {
    const h = await open();
    const { value: id } = await h.site.mutation(api.site.create, { docType: "testimonial", values: review, order: 3 });
    await h.save("testimonial", id, "authorRole", "Mariage, août 2026");
    expect(groupDrafts(await h.drafts())).toHaveLength(1);
    await h.publish();
    expect(doc(id)).toMatchObject({ _type: "testimonial", source: "direct", order: 3, authorRole: "Mariage, août 2026" });
  });
  test("retirer une fiche la retire aussi des pages qui la citent, et l'historique la remet", async () => {
    const h = await open();
    const id = "testimonial-alessiane-fahmi";
    await h.save("homePage", "homePage", "testimonials.selectedTestimonials", [{ _key: "a", _ref: id }, { _key: "b", _ref: "testimonial-hamlaoui-lilia" }]);
    await h.publish();
    await h.site.mutation(api.site.remove, { docId: id, docType: "testimonial", before: J(doc(id)) });
    await expect(h.save("testimonial", id, "authorRole", "x")).rejects.toThrow(/attente de retrait/);
    await h.publish();
    expect(doc(id)).toBeUndefined();
    expect(getPath(doc("homePage"), "testimonials.selectedTestimonials")).toMatchObject([{ _ref: "testimonial-hamlaoui-lilia" }]);
    const rev = (await h.site.query(api.site.history, {})).find((r) => r.docId === id)!;
    await h.site.mutation(api.site.restore, { id: rev._id, current: [{ path: "", value: "null" }] });
    await h.publish();
    expect(doc(id)).toMatchObject({ authorName: "Alessiane & Fahmi" });
    expect((await h.site.query(api.site.history, {})).find((r) => r._id === rev._id)?.revertedAt).toBeTypeOf("number");
  });
  test("retirer une fiche jamais publiée nettoie aussi les brouillons qui la citent", async () => {
    const h = await open();
    const { value: id } = await h.site.mutation(api.site.create, { docType: "testimonial", values: review, order: 3 });
    await h.save("homePage", "homePage", "testimonials.selectedTestimonials", [{ _key: "a", _ref: id }]);
    await h.site.mutation(api.site.drop, { ids: [(await h.drafts()).find((d) => d.docId === id)!._id as Id<"siteDrafts">] });
    expect(await h.drafts()).toEqual([]);
  });
  test("changer l'ordre compte pour une seule modification", async () => {
    const h = await open();
    await h.site.mutation(api.site.reorder, { docType: "testimonial", items: [{ docId: "testimonial-alessiane-fahmi", docLabel: "A", before: 1, after: 2 }, { docId: "testimonial-hamlaoui-lilia", docLabel: "B", before: 2, after: 1 }] });
    expect(groupDrafts(await h.drafts())).toHaveLength(1);
    expect(await h.publish()).toMatchObject({ count: 1 });
    expect(doc("testimonial-hamlaoui-lilia")?.order).toBe(1);
  });
  test("deux fiches ne peuvent pas avoir la même adresse", async () => {
    const h = await open();
    const values = [{ path: "title", value: J("Bien choisir la date") }, { path: "type", value: J("mariage") }, { path: "cover", value: J({ asset: { _ref: "image-abc-800x600-jpg" }, alt: "Une table" }) }];
    await h.site.mutation(api.site.create, { docType: "realisation", values });
    await h.site.mutation(api.site.create, { docType: "realisation", values });
    await expect(h.publish()).rejects.toThrow(/même titre/);
  });
  test("un avis repris de Google et un champ protégé ne se modifient pas", async () => {
    const h = await open();
    await expect(h.save("testimonial", "google-review-1", "quote", "x".repeat(30))).rejects.toThrow(/Google/);
    await expect(h.save("pack", "pack-1", "slug", "autre")).rejects.toThrow(/ne se modifie pas/);
    await expect(h.save("siteSettings", "homePage", "phone", "1")).rejects.toThrow(/ne se modifie pas/);
  });
});

describe("lien avec le site", () => {
  test("sans réglages, dit ce qui manque sans rien appeler", async () => {
    const h = await open();
    vi.stubEnv("SANITY_WRITE_TOKEN", "");
    expect(await h.site.action(api.site.load, {})).toEqual({ state: "absent", missing: ["SANITY_WRITE_TOKEN"] });
  });
  test("le jeton ne sort jamais, et une autre adresse que cette machine est ignorée", async () => {
    const h = await open();
    expect(J(await h.site.action(api.site.load, {}))).not.toContain("Bearer");
    vi.stubEnv("SANITY_API_URL", "https://ailleurs.example");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => (urls.push(u), new Response("{}", { status: 401 })));
    await expect(h.site.action(api.site.load, {})).rejects.toThrow(/refuse la connexion/);
    expect(new URL(urls[0]).host).toBe("essai.api.sanity.io");
  });
  test("une photo part vers Sanity, un autre fichier est refusé", async () => {
    const h = await open();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 3, 32, 0, 0, 2, 88]);
    const put = (b: Uint8Array) => h.t.run((ctx) => ctx.storage.store(new Blob([b as BlobPart])));
    expect(await h.site.action(api.site.photo, { storageId: await put(png) })).toMatch(/^image-.+-800x600-png$/);
    const bad = await put(new TextEncoder().encode("<svg onload=alert(1)>"));
    await expect(h.site.action(api.site.photo, { storageId: bad })).rejects.toThrow(/JPEG/);
    expect(await h.t.run((ctx) => ctx.storage.getUrl(bad))).toBeNull();
  });
  test("l'aperçu à l'écran et la mise en ligne donnent le même résultat", async () => {
    const h = await open();
    await h.save("mariagePage", "mariagePage", "hero.subtitle", "Autre texte");
    await h.save("mariagePage", "mariagePage", "trustBar.enabled", false);
    const seen = overlay([...fake.docs.values()], await h.drafts()).get("mariagePage")!;
    await h.publish();
    expect(same(bare(doc("mariagePage")!), bare(seen))).toBe(true);
  });
});
