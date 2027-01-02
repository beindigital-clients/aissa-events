/**
 * Mon site. Les textes et photos restent dans Sanity ; le hub garde seulement les modifications préparées (`siteDrafts`) et
 * l'historique (`siteRevisions`). Toute l'équipe prépare, seule l'administratrice met en ligne.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import { action, fail, mutation, query, requireAdmin } from "./lib/functions";
import { clean, log, must } from "./model/core";
import { collectionOf, findField, fullPath, isSingleton, PAGES, sectionsOf, type Collection } from "./model/siteFields";
import { bare, cleanField, detach, docName, fromGoogle, groupDrafts, isDocId, labelOf, pack, plan, same, setPath, slugify, type Change, type SiteDoc } from "./model/siteModel";
import { newKey, plainText } from "./model/siteRich";
import { checkPage, needLink, readSite, refreshSite, sendImage, siteLink, siteUrl, writeSite, type Seen } from "./model/siteSanity";

const MAX_JSON = 300_000;
const vValue = v.string();

const read = (json: string): unknown => {
  if (json.length > MAX_JSON) throw fail("Ce contenu est trop long pour être enregistré.");
  try {
    return JSON.parse(json) as unknown;
  } catch {
    throw fail("Ce contenu n'est pas lisible. Rechargez la page.");
  }
};
function target(docType: string, docId: string): void {
  if (!isDocId(docId) || !(isSingleton(docType) ? docId === docType : collectionOf(docType))) throw fail("Cette partie du site ne se modifie pas ici.");
  if (fromGoogle(docId)) throw fail("Cet avis vient de Google et se met à jour tout seul. Il ne se modifie pas ici.");
}
const collection = (docType: string): Collection => {
  const c = collectionOf(docType);
  if (!c) throw fail("Cette partie du site ne se modifie pas ici.");
  return c;
};
const draftsOf = (ctx: Pick<MutationCtx, "db">, docId: string) => ctx.db.query("siteDrafts").withIndex("by_doc", (q) => q.eq("docId", docId)).collect();

// ------------------------------------------------------------------------------------------------ lecture

/** Le contenu en ligne. Sans lien avec Sanity, dit seulement ce qui manque. */
export const load = action({
  args: {},
  handler: async (): Promise<{ state: "absent"; missing: string[] } | { state: "ok"; docs: SiteDoc[]; cdn: string; url: string }> => {
    const l = siteLink();
    if ("missing" in l) return { state: "absent", missing: l.missing };
    return { state: "ok", docs: (await readSite(l.link)).filter((d) => !d._id.includes(".")), cdn: l.link.cdn, url: siteUrl() };
  },
});

export const drafts = query({ args: {}, handler: async (ctx) => (await ctx.db.query("siteDrafts").collect()).map((d) => ({ ...d, docType: d.docType ?? "", docLabel: d.docLabel ?? "" })) });

export const history = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("siteRevisions").withIndex("by_at").order("desc").take(60);
    return Promise.all(rows.map(async (r) => ({ ...r, by: r.userId ? ((await ctx.db.get(r.userId))?.name ?? "") : "" })));
  },
});

// ------------------------------------------------------------------------------------------------ préparation

/** Enregistre un champ préparé. Revenir au contenu en ligne efface le brouillon. */
async function put(ctx: MutationCtx, d: { docId: string; docType: string; docLabel: string; path: string; before: unknown; after: unknown; revisionId?: Id<"siteRevisions"> }): Promise<void> {
  const rows = await draftsOf(ctx, d.docId);
  const whole = rows.find((r) => r.path === "");
  if (whole && whole.after === "null") throw fail(`${d.docLabel} est en attente de retrait. Annulez d'abord ce retrait.`);
  if (whole) {
    const doc = setPath(read(whole.after) as SiteDoc, d.path, d.after, d.docType);
    await ctx.db.patch(whole._id, { after: pack(doc), docLabel: docName(doc, d.docType), updatedAt: Date.now() });
    return;
  }
  const row = rows.find((r) => r.path === d.path);
  if (same(d.before, d.after)) {
    if (row) await ctx.db.delete(row._id);
    return;
  }
  const value = { docId: d.docId, docType: d.docType, docLabel: clean(d.docLabel, 160), path: d.path, label: labelOf(d.docType, d.path), before: pack(d.before), after: pack(d.after), updatedAt: Date.now(), revisionId: d.revisionId };
  if (row) await ctx.db.replace(row._id, value);
  else await ctx.db.insert("siteDrafts", value);
}

export const save = mutation({
  args: { docId: v.string(), docType: v.string(), docLabel: v.string(), changes: v.array(v.object({ path: v.string(), before: vValue, after: vValue })) },
  handler: async (ctx, a) => {
    target(a.docType, a.docId);
    for (const c of a.changes) {
      const hit = findField(a.docType, c.path);
      if (!hit || c.path === "order") throw fail("Cette partie du site ne se modifie pas ici.");
      const before = read(c.before);
      await put(ctx, { docId: a.docId, docType: a.docType, docLabel: a.docLabel, path: c.path, before, after: cleanField(hit.field, read(c.after), before) });
    }
    return null;
  },
});

/** Une nouvelle fiche. L'adresse de la page (`slug`) vient du titre et ne change plus ensuite, pour ne casser aucun lien. */
export const create = mutation({
  args: { docType: v.string(), values: v.array(v.object({ path: v.string(), value: vValue })), order: v.optional(v.number()), slug: v.optional(v.string()) },
  handler: async (ctx, a): Promise<string> => {
    const c = collection(a.docType);
    const docId = `${a.docType}-${newKey()}`;
    let doc: SiteDoc = { _id: docId, _type: a.docType, ...c.defaults };
    for (const s of sectionsOf(a.docType))
      for (const field of s.fields) {
        const path = fullPath(s, field);
        const given = a.values.find((x) => x.path === path);
        const value = cleanField(field, given ? read(given.value) : null, null);
        if (value !== null) doc = setPath(doc, path, value);
      }
    if (c.slug) {
      const current = slugify(a.slug || docName(doc));
      if (!current) throw fail("Le titre doit contenir des lettres ou des chiffres.");
      doc.slug = { _type: "slug", current };
    }
    if (c.sort === "order") doc.order = Number.isInteger(a.order) ? a.order : 0;
    const body = pack(doc);
    if (body.length > MAX_JSON) throw fail("Ce contenu est trop long pour être enregistré.");
    await ctx.db.insert("siteDrafts", { docId, docType: a.docType, docLabel: docName(doc), path: "", label: c.add, before: "null", after: body, updatedAt: Date.now() });
    return docId;
  },
});

/** Prépare le retrait d'une fiche. Une fiche jamais mise en ligne disparaît tout de suite. */
export const remove = mutation({
  args: { docId: v.string(), docType: v.string(), before: vValue },
  handler: async (ctx, a) => {
    target(a.docType, a.docId);
    const c = collection(a.docType);
    const rows = await draftsOf(ctx, a.docId);
    const created = rows.find((r) => r.path === "" && r.before === "null");
    for (const r of rows) await ctx.db.delete(r._id);
    if (created) return void (await forget(ctx, a.docId)), null;
    const before = read(a.before) as SiteDoc | null;
    if (!before || before._id !== a.docId) throw fail("Cette fiche n'existe plus sur le site. Rechargez la page.");
    await ctx.db.insert("siteDrafts", { docId: a.docId, docType: a.docType, docLabel: docName(before), path: "", label: `Retirer ${c.the}`, before: pack(bare(before)), after: "null", updatedAt: Date.now() });
    return null;
  },
});

/** Une fiche abandonnée avant sa mise en ligne ne doit plus être citée par d'autres brouillons. */
async function forget(ctx: MutationCtx, docId: string): Promise<void> {
  for (const r of await ctx.db.query("siteDrafts").collect()) {
    if (!r.after.includes(`"${docId}"`)) continue;
    const box = { _id: "x", _type: "x", value: JSON.parse(r.after) as unknown } as SiteDoc;
    const after = detach(box, docId).reduce((x, h) => setPath(x, h.path, h.value), box).value ?? null;
    if (same(after, JSON.parse(r.before))) await ctx.db.delete(r._id);
    else await ctx.db.patch(r._id, { after: pack(after), updatedAt: Date.now() });
  }
}

export const reorder = mutation({
  args: { docType: v.string(), items: v.array(v.object({ docId: v.string(), docLabel: v.string(), before: v.union(v.number(), v.null()), after: v.number() })) },
  handler: async (ctx, a) => {
    if (collection(a.docType).sort !== "order") throw fail("L'ordre de cette liste se fait tout seul.");
    for (const i of a.items) {
      if (!isDocId(i.docId) || !Number.isInteger(i.after)) throw fail("Cet ordre n'est pas valable.");
      target(a.docType, i.docId);
      await put(ctx, { docId: i.docId, docType: a.docType, docLabel: i.docLabel, path: "order", before: i.before, after: i.after });
    }
    return null;
  },
});

/** Abandonne des modifications préparées. Sans liste : toutes. */
export const drop = mutation({
  args: { ids: v.optional(v.array(v.id("siteDrafts"))) },
  handler: async (ctx, { ids }) => {
    const rows = ids ? (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter((r) => r !== null) : await ctx.db.query("siteDrafts").collect();
    for (const r of rows) await ctx.db.delete(r._id);
    for (const r of rows) if (r.path === "" && r.before === "null") await forget(ctx, r.docId);
    return rows.length;
  },
});

/** Le contenu en ligne a changé, et la personne préfère sa version : le brouillon repart de ce qui est en ligne maintenant. */
export const keepMine = mutation({
  args: { id: v.id("siteDrafts"), before: vValue },
  handler: async (ctx, { id, before }) => {
    const row = await must(ctx, id, "Cette modification");
    const now = read(before);
    const field = row.path && row.docType ? findField(row.docType, row.path)?.field : undefined;
    // « avant » vient de l'écran : il ne doit pas faire passer une valeur que le champ refuse
    if (field) cleanField(field, JSON.parse(row.after), now);
    if (same(now, JSON.parse(row.after))) await ctx.db.delete(id);
    else await ctx.db.patch(id, { before: pack(now), updatedAt: Date.now() });
    return null;
  },
});

/** Prépare le retour à une version précédente. `current` : ce qui est en ligne maintenant, aux mêmes endroits. */
export const restore = mutation({
  args: { id: v.id("siteRevisions"), current: v.array(v.object({ path: v.string(), value: vValue })) },
  handler: async (ctx, { id, current }) => {
    const rev = await must(ctx, id, "Cette version");
    const docType = rev.docType ?? "";
    let n = 0;
    for (const c of rev.changes) {
      const now = read(current.find((x) => x.path === c.path)?.value ?? "null");
      const back = JSON.parse(c.before) as unknown;
      if (same(now, back)) continue;
      n++;
      if (c.path === "") {
        for (const r of await draftsOf(ctx, rev.docId)) await ctx.db.delete(r._id);
        await ctx.db.insert("siteDrafts", { docId: rev.docId, docType, docLabel: rev.docLabel, path: "", label: back ? `Remettre ${collectionOf(docType)?.the ?? "cette page"}` : `Retirer ${collectionOf(docType)?.the ?? "cette page"}`, before: pack(now && bare(now as SiteDoc)), after: pack(back), updatedAt: Date.now(), revisionId: id });
      } else await put(ctx, { docId: rev.docId, docType, docLabel: rev.docLabel, path: c.path, before: now, after: back, revisionId: id });
    }
    if (!n) throw fail("Le site affiche déjà cette version.");
    return n;
  },
});

// ------------------------------------------------------------------------------------------------ photos

const SIGNATURES: [string, (b: Uint8Array) => boolean][] = [
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ["image/webp", (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP"],
];
/** Envoie vers Sanity une photo déposée dans Convex, puis efface la copie. Rend l'identifiant de l'image. */
export const photo = action({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }): Promise<string> => {
    const blob = await ctx.storage.get(storageId);
    if (!blob) throw fail("La photo n'est pas arrivée. Réessayez.");
    // un identifiant déjà rangé dans une autre rubrique ne doit ni partir ni être effacé
    if (await ctx.runQuery(internal.site.filed_, { storageId })) throw fail("Ce fichier appartient à une autre rubrique.");
    try {
      const link = needLink();
      const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      const type = SIGNATURES.find(([, is]) => is(head))?.[0];
      if (!type) throw fail("Choisissez une photo au format JPEG, PNG ou WebP.");
      if (blob.size > 10 * 1024 * 1024) throw fail("Cette photo dépasse 10 Mo. Choisissez-en une plus légère.");
      return await sendImage(link, blob, type);
    } finally {
      await ctx.storage.delete(storageId);
    }
  },
});
export const filed_ = internalQuery({ args: { storageId: v.id("_storage") }, handler: async (ctx, { storageId }) => !!(await ctx.db.query("files").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first()) });

// ------------------------------------------------------------------------------------------------ mise en ligne

export const rows_ = internalQuery({ args: { ids: v.array(v.id("siteDrafts")) }, handler: async (ctx, { ids }): Promise<Doc<"siteDrafts">[]> => (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter((r) => r !== null) });

export type Published = { state: "conflit" } | { state: "fait"; count: number; path: string; seen: Seen };

/** Met en ligne les modifications relues, et elles seules : une modification ajoutée entre-temps attend la fois suivante. */
export const publish = action({
  args: { drafts: v.array(v.object({ id: v.id("siteDrafts"), updatedAt: v.number() })) },
  handler: async (ctx, a): Promise<Published> => {
    requireAdmin(ctx.user);
    const link = needLink();
    const rows = (await ctx.runQuery(internal.site.rows_, { ids: a.drafts.map((d) => d.id) })).map((r) => ({ ...r, docType: r.docType ?? "", docLabel: r.docLabel ?? "" }));
    if (!rows.length) throw fail("Il n'y a plus rien à mettre en ligne.");
    if (rows.length < a.drafts.length || rows.some((r) => r.updatedAt !== a.drafts.find((d) => d.id === r._id)?.updatedAt)) throw fail("Une modification vient de changer. Relisez la liste, puis mettez en ligne.");

    const docs = await readSite(link);
    const p = plan(docs, rows);
    if (p.conflicts.length) return { state: "conflit" };
    for (const d of p.docs) {
      const made = d.kind === "create" ? (JSON.parse(d.changes[0].after) as SiteDoc) : null;
      const slug = (made?.slug as { current?: string } | undefined)?.current;
      if (slug && [...docs, ...p.docs.filter((x) => x !== d && x.kind === "create").map((x) => JSON.parse(x.changes[0].after) as SiteDoc)].some((x) => x._type === d.docType && x._id.replace(/^drafts\./, "") !== d.docId && (x.slug as { current?: string } | undefined)?.current === slug)) throw fail(`« ${d.docLabel} » porte le même titre qu'une fiche déjà en ligne. Changez son titre.`);
    }
    if (p.mutations.length) {
      try {
        if ((await writeSite(link, p.mutations)) === "conflit") return { state: "conflit" };
      } catch (e) {
        // la réponse s'est peut-être perdue en route : on relit avant de conclure à un échec
        const left = await readSite(link).then((now) => plan(now, rows), () => null);
        if (!left || left.conflicts.length || left.mutations.length) throw e;
      }
    }
    await ctx.runMutation(internal.site.published_, { userId: ctx.user._id, docs: p.docs, drafts: a.drafts });

    const where = address(p.docs, docs);
    await refreshSite();
    return { state: "fait", count: groupDrafts(rows).length, path: where.path, seen: await checkPage(where.path, where.text) };
  },
});

/** La page à montrer après la mise en ligne, et un nouveau texte à y chercher. */
function address(changed: { docId: string; docType: string; kind: string; changes: Change[] }[], docs: SiteDoc[]): { path: string; text: string | null } {
  const d = changed.find((x) => isSingleton(x.docType) && x.kind !== "delete") ?? changed.find((x) => x.kind !== "delete") ?? changed[0];
  if (!d) return { path: "/", text: null };
  const page = PAGES.find((p) => p.doc === d.docType || p.collection?.type === d.docType);
  const c = collectionOf(d.docType);
  const doc = d.kind === "create" ? (JSON.parse(d.changes[0].after) as SiteDoc) : docs.find((x) => x._id === d.docId);
  const slug = (doc?.slug as { current?: string } | undefined)?.current;
  const path = c?.url && slug && d.kind !== "delete" ? `${c.url}${slug}` : (page?.url ?? "/");
  // seuls les textes affichés tels quels peuvent se vérifier, et seulement sur leur propre page
  const own = isSingleton(d.docType) || (!!c?.url && d.kind !== "delete");
  const text = own && d.kind === "edit" ? d.changes.flatMap((x) => {
    const field = findField(d.docType, x.path);
    if (!field || field.section.key === "seo" || !["texte", "long", "titre", "riche"].includes(field.field.kind)) return [];
    const value = JSON.parse(x.after) as unknown;
    return field.field.kind === "riche" ? plainText(value).split("\n").slice(-1) : typeof value === "string" ? [value] : [];
  }).find((t) => t.length > 3) : undefined;
  return { path, text: text ?? null };
}

export const published_ = internalMutation({
  args: {
    userId: v.id("users"),
    docs: v.array(v.object({ docId: v.string(), docType: v.string(), docLabel: v.string(), kind: v.string(), changes: v.array(v.object({ path: v.string(), label: v.string(), before: v.string(), after: v.string() })) })),
    drafts: v.array(v.object({ id: v.id("siteDrafts"), updatedAt: v.number() })),
  },
  handler: async (ctx, a) => {
    const at = Date.now();
    for (const d of a.docs) await ctx.db.insert("siteRevisions", { docId: d.docId, docType: d.docType, docLabel: d.docLabel, at, userId: a.userId, changes: d.changes });
    for (const { id, updatedAt } of a.drafts) {
      const row = await ctx.db.get(id);
      if (!row) continue;
      if (row.revisionId && (await ctx.db.get(row.revisionId))) await ctx.db.patch(row.revisionId, { revertedAt: at });
      if (row.updatedAt === updatedAt) {
        await ctx.db.delete(id);
        continue;
      }
      // modifié pendant l'envoi : ce qui vient de partir devient le nouveau point de départ
      const sent = a.docs.find((d) => d.docId === row.docId)?.changes.find((c) => c.path === row.path);
      if (sent) await ctx.db.patch(id, { before: sent.after });
    }
    if (a.docs.length) {
      const names = [...new Set(a.docs.map((d) => d.docLabel))];
      await log(ctx, { text: `Site mis en ligne : ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` et ${names.length - 3} de plus` : ""}`, kind: "site", by: "equipe", userId: a.userId });
    }
    return null;
  },
});
