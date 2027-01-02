import { jsonToConvex, v, convexToJson, type JSONValue, type Value } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { publicMutation, currentUser, fail, type UndoOp } from "./lib/functions";
import { assertFree } from "./model/core";

export const UNDO_MS = 10 * 60_000;
const LATER = "Une autre modification a eu lieu depuis : cette action ne peut plus être annulée.";

/** Où une fiche est citée : table, index, champ. */
const CITED: Record<string, [string, string, string][]> = {
  clients: ["quotes", "events", "invoices", "requests"].map((t) => [t, "by_client", "clientId"]),
  events: ["quotes", "amendments", "invoices", "orders", "expenses", "inventories", "gear", "files", "emails"].map((t) => [t, "by_event", "eventId"]),
  requests: [["requestMessages", "by_request", "requestId"], ["events", "by_request", "requestId"]],
  vendors: ["orders", "catalogItems", "vendorDocs"].map((t) => [t, "by_vendor", "vendorId"]),
  stockItems: ["catalogItems", "gear"].map((t) => [t, "by_stock", "stockItemId"]),
};
type Row = { _id: string; _creationTime: number };
type Reader = { query(t: string): { withIndex(i: string, f: (q: { eq(f: string, v: string): unknown }) => unknown): { collect(): Promise<Row[]> } } };

/**
 * Ce que la comparaison des fiches ne voit pas : des fiches créées depuis qui citent celles qui vont disparaître ou revenir en arrière,
 * et une facture numérotée envoyée par une autre action.
 */
async function assertAlone(ctx: MutationCtx, ops: readonly UndoOp[], at: number): Promise<void> {
  const db = ctx.db as unknown as Reader;
  const mine = new Set(ops.map((op) => op.id));
  for (const op of ops) {
    const [was, is] = [op.before, op.after] as [Record<string, unknown> | null, Record<string, unknown> | null];
    if (op.table === "invoices" && is?.number && was?.number !== is.number) {
      const mails = await ctx.db.query("emails").withIndex("by_event", (q) => q.eq("eventId", is.eventId as Id<"events">)).collect();
      if (mails.some((m) => m.invoiceId === op.id && !mine.has(m._id))) throw fail(`La facture ${is.number as string} est déjà partie chez le client : corrigez-la par un avoir.`);
    }
  }
  for (const op of ops) {
    const [was, is] = [op.before, op.after] as [Record<string, unknown> | null, Record<string, unknown> | null];
    const back = was === null || (op.table === "events" && is !== null && was.status !== is.status);
    if (!back) continue;
    for (const [table, index, field] of CITED[op.table] ?? []) {
      const rows = await db.query(table).withIndex(index, (q) => q.eq(field, op.id)).collect();
      if (rows.some((r) => !mine.has(r._id) && (was === null || r._creationTime > at))) throw fail(LATER);
    }
    if (was === null && op.table === "catalogItems" && (await ctx.db.query("catalogItems").collect()).some((i) => !mine.has(i._id) && i.components?.some((c) => c.itemId === op.id))) throw fail(LATER);
  }
}
/** Un événement qui reprend sa date la trouve peut-être prise. */
async function assertStillFree(ctx: MutationCtx, e: Doc<"events"> | null): Promise<void> {
  if (e && e.kind !== "visite" && (e.status === "confirme" || e.status === "termine")) await assertFree(ctx, { date: e.date, venue: e.venue, startTime: e.startTime, endTime: e.endTime, exceptEventId: e._id });
}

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
        throw fail(op.table === "emails" ? "Le message est déjà parti : cette action ne peut plus être annulée." : LATER);
      }
    }
    await assertAlone(ctx, ops, row._creationTime);
    // une fiche effacée revient avec un nouvel identifiant : les fiches qui la citent le reprennent
    const renamed = new Map<string, string>();
    const before = (op: UndoOp): Record<string, Value> => {
      let text = JSON.stringify(op.before);
      for (const [from, to] of renamed) text = text.replaceAll(`"${from}"`, `"${to}"`);
      const doc = { ...(jsonToConvex(JSON.parse(text) as JSONValue) as Record<string, Value>) };
      delete doc._id;
      delete doc._creationTime;
      return doc;
    };
    const gone = ops.filter((op) => op.before !== null && op.after === null);
    for (const op of gone) renamed.set(op.id, await db.insert(op.table, before(op)));
    if (gone.length > 1) for (const op of gone) await db.replace(renamed.get(op.id)!, before(op));
    for (const op of [...ops].reverse()) {
      if (op.before === null) await db.delete(op.id);
      else if (op.after !== null) await db.replace(op.id, before(op));
    }
    const slot = (d: unknown) => { const e = d as Doc<"events"> | null; return e && [e.status === "confirme" || e.status === "termine", e.date, e.startTime, e.endTime].join(); };
    for (const op of ops) if (op.table === "events" && op.before !== null && slot(op.before) !== slot(op.after)) await assertStillFree(ctx, await ctx.db.get((renamed.get(op.id) ?? op.id) as Id<"events">));
    await ctx.db.delete(undoId);
    return null;
  },
});
