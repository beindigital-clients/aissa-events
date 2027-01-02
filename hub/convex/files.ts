/** Fichiers : photos d'état des lieux, attestations, factures de prestataires. Limités à 10 Mo, images et PDF. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { fail, mutation } from "./lib/functions";
import { clean } from "./model/core";

export const MAX_FILE = 10 * 1024 * 1024;
const TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

export const uploadUrl = mutation({ args: {}, undo: false, handler: (ctx) => ctx.storage.generateUploadUrl() });

/** Enregistre un fichier tout juste déposé. Le type et la taille sont ceux constatés par le stockage, pas ceux annoncés. */
export async function saveFile(ctx: MutationCtx, a: { storageId: Id<"_storage">; name: string; by: "equipe" | "client"; eventId?: Id<"events"> }): Promise<Id<"files">> {
  const meta = await ctx.db.system.get(a.storageId);
  if (!meta) throw fail("Le fichier n'est pas arrivé. Réessayez.");
  if (await ctx.db.query("files").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first()) throw fail("Ce fichier est déjà enregistré.");
  const type = meta.contentType ?? "";
  if (meta.size > MAX_FILE) throw fail("Ce fichier dépasse 10 Mo. Choisissez-en un plus léger.");
  if (!TYPES.test(type)) throw fail("Seuls les photos et les PDF sont acceptés.");
  return ctx.db.insert("files", { storageId: a.storageId, name: clean(a.name, 120) || "Fichier", type, size: meta.size, by: a.by, eventId: a.eventId, at: Date.now() });
}

export const save = mutation({ args: { storageId: v.id("_storage"), name: v.string(), eventId: v.optional(v.id("events")) }, handler: (ctx, a) => saveFile(ctx, { ...a, by: "equipe" }) });

export type FileView = { _id: Id<"files">; name: string; type: string; size: number; url: string | null; at: number };
export async function fileView(ctx: QueryCtx, id: Id<"files"> | undefined): Promise<FileView | null> {
  const f: Doc<"files"> | null = id ? await ctx.db.get(id) : null;
  return f ? { _id: f._id, name: f.name, type: f.type, size: f.size, at: f.at, url: await ctx.storage.getUrl(f.storageId) } : null;
}
