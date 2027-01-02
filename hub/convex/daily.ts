/** Travaux du matin : soldes à émettre, événements passés, ménage des traces périmées. */
import { internal } from "./_generated/api";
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
      // une facture qui ne peut pas partir ne retient pas les autres
      try {
        await issueInvoice(ctx, i._id, { by: "systeme" });
        await emailInvoice(ctx, i._id, false);
      } catch (e) {
        console.error(`Facture ${i._id} non émise`, e);
      }
    }
    for (const e of await ctx.db.query("events").withIndex("by_status", (q) => q.eq("status", "confirme").lt("date", today)).collect()) await ctx.db.patch(e._id, { status: "termine" });
    const now = Date.now();
    // un envoi interrompu en cours de route resterait « en attente » pour toujours
    for (const m of await ctx.db.query("emails").withIndex("by_status", (q) => q.eq("status", "attente").lt("createdAt", now - 3_600_000)).take(200)) {
      if ((m.sendingAt ?? 0) > now - 3_600_000) continue;
      await ctx.db.patch(m._id, { status: "echec", error: "L'envoi a été interrompu.", sendingAt: undefined, ...(m.kind === "acces" ? { action: undefined } : {}) });
    }
    await ctx.scheduler.runAfter(0, internal.daily.undos, {});
    for (const r of await ctx.db.query("rateLimits").take(1000)) if (r.times.every((t) => now - t > 86_400_000)) await ctx.db.delete(r._id);
    for (const s of await ctx.db.query("authSessions").take(1000)) if (s.expiresAt < now || (s.revokedAt ?? now) < now - 30 * 86_400_000) await ctx.db.delete(s._id);
    // un fichier déposé mais jamais rattaché à une fiche : refusé, abandonné, ou envoyé par une adresse de dépôt détournée
    for (const f of await ctx.db.system.query("_storage").order("desc").take(1000)) {
      if (now - f._creationTime < 86_400_000) continue;
      if (!(await ctx.db.query("files").withIndex("by_storage", (q) => q.eq("storageId", f._id)).first())) await ctx.storage.delete(f._id);
    }
    // un lien d'accès périmé ou déjà utilisé ne sert plus
    for (const l of await ctx.db.query("authLinks").take(1000)) if (l.expiresAt < now || (l.usedAt ?? now) < now - 86_400_000) await ctx.db.delete(l._id);
    return null;
  },
});

/** Les actions qu'on ne peut plus annuler s'effacent par dix : chacune peut peser 400 Ko, et une opération lit 16 Mo au plus. */
export const undos = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    const old = await ctx.db.query("undos").withIndex("by_at", (q) => q.lt("at", Date.now() - UNDO_MS)).take(10);
    for (const u of old) await ctx.db.delete(u._id);
    if (old.length === 10) await ctx.scheduler.runAfter(0, internal.daily.undos, {});
    return null;
  },
});
