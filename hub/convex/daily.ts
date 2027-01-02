/** Travaux du matin : soldes à émettre, événements passés, ménage des traces périmées. */
import { internalMutation } from "./_generated/server";
import { todayParis } from "./model/core";
import { emailInvoice, issueInvoice } from "./model/engine";
import { UNDO_MS } from "./undo";

export const run = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    const today = todayParis();
    for (const i of await ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "prevue")).collect()) {
      if (i.issueOn > today) continue;
      await issueInvoice(ctx, i._id, { by: "systeme" });
      await emailInvoice(ctx, i._id, false);
    }
    for (const e of await ctx.db.query("events").withIndex("by_status", (q) => q.eq("status", "confirme").lt("date", today)).collect()) await ctx.db.patch(e._id, { status: "termine" });
    const now = Date.now();
    for (const u of await ctx.db.query("undos").withIndex("by_at", (q) => q.lt("at", now - UNDO_MS)).take(500)) await ctx.db.delete(u._id);
    for (const r of await ctx.db.query("rateLimits").take(1000)) if (r.times.every((t) => now - t > 86_400_000)) await ctx.db.delete(r._id);
    for (const s of await ctx.db.query("authSessions").take(1000)) if (s.expiresAt < now || (s.revokedAt ?? now) < now - 30 * 86_400_000) await ctx.db.delete(s._id);
    // un lien d'accès périmé ou déjà utilisé ne sert plus
    for (const l of await ctx.db.query("authLinks").take(1000)) if (l.expiresAt < now || (l.usedAt ?? now) < now - 86_400_000) await ctx.db.delete(l._id);
    return null;
  },
});
