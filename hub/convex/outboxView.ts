/** Les messages sortants, pour l'écran « Messages envoyés ». Un message d'accès porte un lien personnel : il n'est jamais affiché. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { emailText } from "./lib/emailHtml";
import { query } from "./lib/functions";
import { mailReady } from "./model/mail";

export const MAIL_KIND: Record<string, string> = { acces: "Accès au hub", alerte: "Alerte pour vous", essai: "Essai", facture: "Facture", relance: "Rappel de paiement", signature: "Confirmation de signature", devis: "Devis", reponse: "Réponse à une demande", commande: "Commande", modification: "Modification", assurance: "Assurance", prestataire: "Prestataire" };
export interface OutMail { _id: Id<"emails">; to: string; toName: string; subject: string; kind: string; status: Doc<"emails">["status"]; error: string | null; at: number; text: string | null; href: string | null }

const view = (m: Doc<"emails">): OutMail => ({
  _id: m._id, to: m.to, toName: m.toName ?? "", subject: m.subject, kind: MAIL_KIND[m.kind] ?? "Message", status: m.status, error: m.error ?? null, at: m.sentAt ?? m.createdAt, text: m.kind === "acces" ? null : emailText(m),
  href: m.eventId ? `/evenements/${m.eventId}` : m.orderId ? `/achats?fiche=${m.orderId}` : m.requestId ? `/demandes?fiche=${m.requestId}` : m.quoteId ? `/devis?fiche=${m.quoteId}` : null,
});
/** Un message d'accès à recopier n'a pas de sens ici : son lien se copie dans « Accès », au moment de l'invitation. */
export const visible = (m: Doc<"emails">, admin: boolean): boolean => m.kind !== "acces" || (admin && m.status !== "manuel");

export async function pendingMails(ctx: QueryCtx, admin: boolean): Promise<Doc<"emails">[]> {
  const rows = await Promise.all((["echec", "manuel"] as const).map((s) => ctx.db.query("emails").withIndex("by_status", (q) => q.eq("status", s)).order("desc").take(100)));
  return rows.flat().filter((m) => visible(m, admin)).sort((a, b) => b.createdAt - a.createdAt);
}

export const list = query({
  args: { only: v.union(v.literal("attente"), v.literal("tous")) },
  handler: async (ctx, { only }) => {
    const admin = ctx.user.role === "admin";
    const pending = await pendingMails(ctx, admin);
    const rows = only === "attente" ? pending : (await ctx.db.query("emails").order("desc").take(200)).filter((m) => visible(m, admin));
    return { rows: rows.map(view), pending: pending.length, ready: mailReady() };
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }): Promise<OutMail | null> => {
    const key = ctx.db.normalizeId("emails", id);
    const m = key ? await ctx.db.get(key) : null;
    return m && visible(m, ctx.user.role === "admin") ? view(m) : null;
  },
});
