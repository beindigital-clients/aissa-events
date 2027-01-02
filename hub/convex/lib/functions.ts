/**
 * Fonctions Convex réservées aux personnes connectées. Tout fichier qui sert l'application importe `query`, `mutation` et `action`
 * d'ici, jamais de `_generated/server` : la personne est vérifiée avant l'exécution et disponible dans `ctx.user`.
 *
 * Chaque `mutation` rend `{ value, undoId }`. Le garde note ce qu'elle écrit : `undo.run` peut donc annuler n'importe quelle action
 * pendant dix minutes. `undo: false` coupe cette possibilité (mots de passe, accès).
 *
 * Les pages publiques (espace client, formulaires, connexion) utilisent `publicQuery`, `publicMutation` et `publicAction`.
 */
import { ConvexError, convexToJson, type ObjectType, type PropertyValidators, type Value } from "convex/values";
import type { RegisteredAction, RegisteredMutation, RegisteredQuery } from "convex/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action as rawAction, mutation as rawMutation, query as rawQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { SESSION_EXPIRED, SIGN_IN_REQUIRED } from "./authCore";

export { action as publicAction, mutation as publicMutation, query as publicQuery } from "../_generated/server";

/** Une erreur écrite pour la personne qui utilise l'application : phrase complète, en français. */
export const fail = (message: string): ConvexError<string> => new ConvexError(message);

export type UserQueryCtx = QueryCtx & { user: Doc<"users"> };
export type UserMutationCtx = MutationCtx & { user: Doc<"users"> };
export type UserActionCtx = ActionCtx & { user: Doc<"users"> };
export type Saved<R> = { value: R; undoId: Id<"undos"> | null };

/** La personne connectée, ou une erreur. Un accès révoqué, expiré ou désactivé est refusé même si son jeton est encore valable. */
export async function currentUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw fail(SIGN_IN_REQUIRED);
  const sid = typeof identity.sid === "string" ? ctx.db.normalizeId("authSessions", identity.sid) : null;
  const session = sid ? await ctx.db.get(sid) : null;
  if (!session || session.revokedAt !== undefined || session.expiresAt <= Date.now() || session.userId !== identity.subject) throw fail(SESSION_EXPIRED);
  const user = await ctx.db.get(session.userId);
  if (!user || user.disabledAt !== undefined) throw fail(SESSION_EXPIRED);
  return user;
}

export const requireAdmin = (user: Doc<"users">): void => {
  if (user.role !== "admin") throw fail("Seule la personne qui administre le hub peut faire cela.");
};

export function query<A extends PropertyValidators, R>(def: { args: A; handler: (ctx: UserQueryCtx, args: ObjectType<A>) => Promise<R> }): RegisteredQuery<"public", ObjectType<A>, Promise<R>> {
  return rawQuery({ args: def.args as PropertyValidators, handler: async (ctx: QueryCtx, args: unknown): Promise<R> => def.handler({ ...ctx, user: await currentUser(ctx) }, args as ObjectType<A>) }) as never;
}

export function action<A extends PropertyValidators, R>(def: { args: A; handler: (ctx: UserActionCtx, args: ObjectType<A>) => Promise<R> }): RegisteredAction<"public", ObjectType<A>, Promise<R>> {
  return rawAction({
    args: def.args as PropertyValidators,
    handler: async (ctx: ActionCtx, args: unknown): Promise<R> => {
      const user: Doc<"users"> = await ctx.runQuery(internal.auth.me_, {});
      return def.handler({ ...ctx, user }, args as ObjectType<A>);
    },
  }) as never;
}

export type UndoOp = { table: string; id: string; before: unknown; after: unknown };
type Row = Record<string, Value | undefined> & { _id: string };

/** Une base qui note, pour chaque fiche touchée, son état avant la première écriture. */
function recording(ctx: MutationCtx) {
  const touched = new Map<string, { table: string; before: Row | null }>();
  const db = ctx.db as unknown as Record<string, (...args: unknown[]) => Promise<unknown>> & { normalizeId(table: string, id: string): string | null };
  const note = async (id: string, table?: string) => {
    if (touched.has(id)) return;
    const before = (await db.get(id)) as Row | null;
    touched.set(id, { table: table ?? tableOf(id), before });
  };
  const tables = ["tasks", "runSteps", "events", "quotes", "amendments", "invoices", "orders", "clients", "requests", "requestMessages", "catalogItems", "vendors", "vendorDocs", "stockItems", "inventories", "gear", "expenses", "files", "emails", "activity", "settings", "counters", "siteDrafts", "siteRevisions", "users"];
  const tableOf = (id: string): string => tables.find((t) => db.normalizeId(t, id)) ?? "";
  const split = (args: unknown[], withValue: boolean): { table?: string; id: string } => (args.length === (withValue ? 3 : 2) ? { table: args[0] as string, id: args[1] as string } : { id: args[0] as string });
  const wrapped = {
    get: db.get.bind(db),
    query: db.query.bind(db),
    normalizeId: db.normalizeId.bind(db),
    system: (ctx.db as { system: unknown }).system,
    insert: async (table: string, doc: unknown) => {
      const id = (await db.insert(table, doc)) as string;
      touched.set(id, { table, before: null });
      return id;
    },
    patch: async (...args: unknown[]) => {
      const { table, id } = split(args, true);
      await note(id, table);
      return db.patch(...args);
    },
    replace: async (...args: unknown[]) => {
      const { table, id } = split(args, true);
      await note(id, table);
      return db.replace(...args);
    },
    delete: async (...args: unknown[]) => {
      const { table, id } = split(args, false);
      await note(id, table);
      return db.delete(...args);
    },
  };
  const ops = async (): Promise<UndoOp[]> => {
    const out: UndoOp[] = [];
    for (const [id, { table, before }] of touched) {
      const after = (await db.get(id)) as Row | null;
      if (!before && !after) continue;
      const a = before ? convexToJson(before as unknown as Value) : null;
      const b = after ? convexToJson(after as unknown as Value) : null;
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ table, id, before: a, after: b });
    }
    return out;
  };
  return { db: wrapped as unknown as MutationCtx["db"], ops };
}

/** Une action trop large (plus de 400 Ko de fiches) ne se garde pas : elle n'est alors pas annulable. */
const MAX_UNDO_CHARS = 400_000;

export function mutation<A extends PropertyValidators, R>(def: { args: A; undo?: false; handler: (ctx: UserMutationCtx, args: ObjectType<A>) => Promise<R> }): RegisteredMutation<"public", ObjectType<A>, Promise<Saved<R>>> {
  return rawMutation({
    args: def.args as PropertyValidators,
    handler: async (ctx: MutationCtx, args: unknown): Promise<Saved<R>> => {
      const user = await currentUser(ctx);
      if (def.undo === false) return { value: await def.handler({ ...ctx, user }, args as ObjectType<A>), undoId: null };
      const rec = recording(ctx);
      const value = await def.handler({ ...ctx, db: rec.db, user }, args as ObjectType<A>);
      const ops = await rec.ops();
      const text = JSON.stringify(ops);
      if (ops.length === 0 || text.length > MAX_UNDO_CHARS) return { value, undoId: null };
      return { value, undoId: await ctx.db.insert("undos", { userId: user._id, at: Date.now(), ops: text }) };
    },
  }) as never;
}
