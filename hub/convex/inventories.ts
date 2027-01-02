/** États des lieux de l'Espace Events : une fiche à l'arrivée, une au départ, pièce par pièce. Signée, elle ne change plus. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { ROOMS } from "../shared/labels";
import { saveFile } from "./files";
import { fail, mutation, type UserMutationCtx } from "./lib/functions";
import { clean, log, money, must } from "./model/core";

const vPhase = v.union(v.literal("entree"), v.literal("sortie"));
type Phase = "entree" | "sortie";
type Room = Doc<"inventories">["rooms"][number];
const MAX_PHOTOS = 12;
const where = { entree: "d'entrée", sortie: "de sortie" } as const;

async function open(ctx: UserMutationCtx, eventId: Id<"events">, phase: Phase): Promise<{ event: Doc<"events">; sheet: Doc<"inventories"> | null }> {
  const event = await must(ctx, eventId, "Cet événement");
  if (event.kind !== "evenement" || event.venue !== "espace") throw fail("Cet événement n'a pas lieu à l'Espace Events.");
  if (event.status === "annule") throw fail("Cet événement est annulé.");
  if (event.status === "option") throw fail("Le devis n'est pas encore signé.");
  const sheet = await ctx.db.query("inventories").withIndex("by_event", (q) => q.eq("eventId", eventId).eq("phase", phase)).first();
  if (sheet?.signature) throw fail(`L'état des lieux ${where[phase]} est signé : il ne change plus.`);
  return { event, sheet };
}
const write = (ctx: UserMutationCtx, eventId: Id<"events">, phase: Phase, sheet: Doc<"inventories"> | null, rooms: Room[]) =>
  sheet ? ctx.db.patch(sheet._id, { rooms }) : ctx.db.insert("inventories", { eventId, phase, rooms });
const known = (key: string): void => {
  if (!ROOMS.some((r) => r.key === key)) throw fail("Cette pièce n'existe pas.");
};
/** Remplace la pièce, dans l'ordre de la visite. */
const withRoom = (rooms: readonly Room[], room: Room): Room[] => ROOMS.flatMap((r) => (r.key === room.key ? [room] : rooms.filter((x) => x.key === r.key)));

export const setRoom = mutation({
  args: { eventId: v.id("events"), phase: vPhase, key: v.string(), state: v.union(v.literal("ok"), v.literal("probleme")), note: v.optional(v.string()), costCents: v.optional(v.number()) },
  handler: async (ctx, a): Promise<null> => {
    known(a.key);
    const { sheet } = await open(ctx, a.eventId, a.phase);
    const old = sheet?.rooms.find((r) => r.key === a.key);
    // Le constat reste en mémoire si l'on touche « Conforme » par erreur ; il ne compte que pour une pièce « à signaler ».
    const note = a.note === undefined ? old?.note : clean(a.note, 500) || undefined;
    const costCents = a.costCents === undefined ? old?.costCents : money(a.costCents, "Le montant") || undefined;
    await write(ctx, a.eventId, a.phase, sheet, withRoom(sheet?.rooms ?? [], { key: a.key, state: a.state, note, costCents: a.phase === "sortie" ? costCents : undefined, photos: old?.photos ?? [] }));
    return null;
  },
});

/** Toutes les pièces pas encore vérifiées sont conformes. */
export const restOk = mutation({
  args: { eventId: v.id("events"), phase: vPhase },
  handler: async (ctx, a): Promise<null> => {
    const { sheet } = await open(ctx, a.eventId, a.phase);
    await write(ctx, a.eventId, a.phase, sheet, ROOMS.map((r) => sheet?.rooms.find((x) => x.key === r.key) ?? { key: r.key, state: "ok" as const, photos: [] }));
    return null;
  },
});

/** Une photo prise dans une pièce pas encore vérifiée la marque conforme : il reste à la signaler si besoin. */
export const addPhoto = mutation({
  args: { eventId: v.id("events"), phase: vPhase, key: v.string(), storageId: v.id("_storage"), name: v.string() },
  handler: async (ctx, a): Promise<null> => {
    known(a.key);
    const { sheet } = await open(ctx, a.eventId, a.phase);
    const old = sheet?.rooms.find((r) => r.key === a.key) ?? { key: a.key, state: "ok" as const, photos: [] };
    if (old.photos.length >= MAX_PHOTOS) throw fail(`${MAX_PHOTOS} photos au plus par pièce. Retirez-en une avant d'en ajouter.`);
    const fileId = await saveFile(ctx, { storageId: a.storageId, name: a.name, by: "equipe", eventId: a.eventId });
    if (!(await must(ctx, fileId)).type.startsWith("image/")) throw fail("Choisissez une photo.");
    await write(ctx, a.eventId, a.phase, sheet, withRoom(sheet?.rooms ?? [], { ...old, photos: [...old.photos, fileId] }));
    return null;
  },
});
export const removePhoto = mutation({
  args: { eventId: v.id("events"), phase: vPhase, key: v.string(), fileId: v.id("files") },
  handler: async (ctx, a): Promise<null> => {
    const { sheet } = await open(ctx, a.eventId, a.phase);
    const old = sheet?.rooms.find((r) => r.key === a.key);
    if (!sheet || !old?.photos.includes(a.fileId)) throw fail("Cette photo n'existe plus.");
    await write(ctx, a.eventId, a.phase, sheet, withRoom(sheet.rooms, { ...old, photos: old.photos.filter((p) => p !== a.fileId) }));
    return null;
  },
});

/** Le client signe sur l'appareil : son nom, et le tracé de sa signature s'il en a fait un. */
export const sign = mutation({
  args: { eventId: v.id("events"), phase: vPhase, name: v.string(), drawing: v.optional(v.id("_storage")) },
  handler: async (ctx, a): Promise<null> => {
    const { event, sheet } = await open(ctx, a.eventId, a.phase);
    const name = clean(a.name, 120);
    if (name.length < 2) throw fail("Indiquez le nom de la personne qui signe.");
    const left = ROOMS.filter((r) => !sheet?.rooms.some((x) => x.key === r.key));
    if (!sheet || left.length) throw fail(`Il reste à vérifier : ${left.map((r) => r.name).join(", ")}.`);
    const mute = sheet.rooms.find((r) => r.state === "probleme" && !r.note);
    if (mute) throw fail(`Décrivez le problème constaté : ${ROOMS.find((r) => r.key === mute.key)?.name ?? "pièce"}.`);
    const fileId = a.drawing ? await saveFile(ctx, { storageId: a.drawing, name: `Signature de ${name}`, by: "client", eventId: a.eventId }) : undefined;
    await ctx.db.patch(sheet._id, { signature: { name, at: Date.now(), way: "en_ligne", fileId } });
    await log(ctx, { kind: "etat_des_lieux", text: `État des lieux ${where[a.phase]} signé par ${name}`, by: "equipe", userId: ctx.user._id, eventId: a.eventId, clientId: event.clientId });
    return null;
  },
});

/** Rouvre une fiche signée par erreur. Le client devra signer de nouveau. */
export const reopen = mutation({
  args: { eventId: v.id("events"), phase: vPhase },
  handler: async (ctx, a): Promise<null> => {
    const event = await must(ctx, a.eventId, "Cet événement");
    const sheet = await ctx.db.query("inventories").withIndex("by_event", (q) => q.eq("eventId", a.eventId).eq("phase", a.phase)).first();
    if (!sheet?.signature) throw fail("Cet état des lieux n'est pas signé.");
    if (event.status === "annule") throw fail("Cet événement est annulé.");
    if (event.caution.status === "rendue") throw fail("La caution est déjà rendue : cet état des lieux ne change plus.");
    await ctx.db.patch(sheet._id, { signature: undefined });
    await log(ctx, { kind: "etat_des_lieux", text: `État des lieux ${where[a.phase]} rouvert`, by: "equipe", userId: ctx.user._id, eventId: a.eventId, clientId: event.clientId });
    return null;
  },
});
