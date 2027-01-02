import { jsonToConvex, v, convexToJson, type JSONValue, type Value } from "convex/values";
import { publicMutation, currentUser, fail, type UndoOp } from "./lib/functions";

export const UNDO_MS = 10 * 60_000;

/**
 * Annule une action : chaque fiche retrouve son état d'avant. Refusé si l'une d'elles a changé depuis, pour ne jamais effacer le
 * travail de quelqu'un d'autre. Un message pas encore parti est retiré de la file d'envoi ; un message déjà parti bloque l'annulation.
 */
export const run = publicMutation({
  args: { undoId: v.id("undos") },
  handler: async (ctx, { undoId }): Promise<null> => {
    const user = await currentUser(ctx);
    const row = await ctx.db.get(undoId);
    if (!row || row.userId !== user._id || Date.now() - row.at > UNDO_MS) throw fail("Il est trop tard pour annuler cette action.");
    const ops = JSON.parse(row.ops) as UndoOp[];
    const db = ctx.db as unknown as { get(id: string): Promise<Value | null>; delete(id: string): Promise<void>; insert(t: string, d: unknown): Promise<string>; replace(id: string, d: unknown): Promise<void> };
    for (const op of ops) {
      const now = await db.get(op.id);
      const json = now ? JSON.stringify(convexToJson(now)) : null;
      if (json !== (op.after === null ? null : JSON.stringify(op.after))) {
        throw fail(op.table === "emails" ? "Le message est déjà parti : cette action ne peut plus être annulée." : "Une autre modification a eu lieu depuis : cette action ne peut plus être annulée.");
      }
    }
    for (const op of [...ops].reverse()) {
      if (op.before === null) await db.delete(op.id);
      else {
        const { _id, _creationTime, ...doc } = jsonToConvex(op.before as JSONValue) as Record<string, Value>;
        void _id;
        void _creationTime;
        if (op.after === null) await db.insert(op.table, doc);
        else await db.replace(op.id, doc);
      }
    }
    await ctx.db.delete(undoId);
    return null;
  },
});
