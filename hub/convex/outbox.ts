import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation } from "./_generated/server";
import { fail, mutation, query, requireAdmin } from "./lib/functions";
import { emailHtml, emailText } from "./lib/emailHtml";
import { SEND_DELAY_MS, mailReady } from "./model/mail";
import { settingsOf } from "./model/settings";

const ENDPOINT = "https://api.resend.com/emails";
const oneLine = (s: string): string => s.replace(/[\r\n\u2028\u2029\u0085]+/g, " ").trim();

/** Adresse d'essai sur cette machine seulement (tests et mode d'essai) : aucun message ne sort alors de l'ordinateur. */
function endpoint(): string {
  const capture = process.env.MAIL_CAPTURE_URL;
  return capture && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(capture) ? capture : ENDPOINT;
}

export const send = internalAction({
  args: { id: v.id("emails") },
  handler: async (ctx, { id }): Promise<null> => {
    const job: { mail: Doc<"emails">; replyTo: string; company: string } | null = await ctx.runMutation(internal.outbox.claim_, { id });
    if (!job) return null;
    const { mail } = job;
    let error: string | undefined;
    try {
      const res = await fetch(endpoint(), {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": id },
        body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [oneLine(mail.to)], subject: oneLine(mail.subject), text: emailText(mail), html: emailHtml(mail, job.company), ...(job.replyTo ? { reply_to: oneLine(job.replyTo) } : {}) }),
      });
      if (!res.ok) error = `La messagerie a refusé l'envoi (${res.status}).`;
    } catch {
      error = "La messagerie n'a pas répondu.";
    }
    await ctx.runMutation(internal.outbox.done_, { id, error });
    return null;
  },
});

/** Prend le message avant de l'envoyer : il ne part qu'une fois, et l'action qui l'a créé ne s'annule plus. */
export const claim_ = internalMutation({
  args: { id: v.id("emails") },
  handler: async (ctx, { id }) => {
    const mail = await ctx.db.get(id);
    if (!mail || mail.status !== "attente" || mail.sendingAt !== undefined) return null;
    if (!mailReady()) {
      await ctx.db.patch(id, { status: "manuel", ...(mail.kind === "acces" ? { action: undefined } : {}) });
      return null;
    }
    await ctx.db.patch(id, { sendingAt: Date.now() });
    const s = await settingsOf(ctx);
    return { mail, replyTo: s.email, company: s.companyName };
  },
});

export const done_ = internalMutation({
  args: { id: v.id("emails"), error: v.optional(v.string()) },
  handler: async (ctx, { id, error }) => {
    const mail = await ctx.db.get(id);
    // un lien d'accès ne reste jamais en clair, même si l'envoi a échoué
    if (mail) await ctx.db.patch(id, { sendingAt: undefined, ...(error ? { status: "echec" as const, error } : { status: "envoye" as const, sentAt: Date.now(), error: undefined }), ...(mail.kind === "acces" ? { action: undefined } : {}) });
    return null;
  },
});

/** Messages qui attendent un geste : envoi manuel ou échec. */
export const waiting = query({
  args: {},
  handler: async (ctx) => {
    const rows = await Promise.all((["echec", "manuel"] as const).map((s) => ctx.db.query("emails").withIndex("by_status", (q) => q.eq("status", s)).order("desc").take(50)));
    return rows.flat().filter((m) => m.kind !== "acces").sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const retry = mutation({
  args: { id: v.id("emails") },
  undo: false,
  handler: async (ctx, { id }) => {
    const mail = await ctx.db.get(id);
    if (!mail || (mail.status !== "echec" && mail.status !== "manuel")) throw fail("Ce message est déjà parti.");
    if (mail.kind === "acces") throw fail("Ce message contenait un lien personnel, qui n'est pas gardé. Créez un nouveau lien dans « Accès de l'équipe ».");
    if (!mailReady()) throw fail("La messagerie n'est pas encore branchée. Copiez le message et envoyez-le vous-même.");
    await ctx.db.patch(id, { status: "attente", error: undefined, sendingAt: undefined });
    await ctx.scheduler.runAfter(SEND_DELAY_MS, internal.outbox.send, { id });
    return null;
  },
});

/** La personne a envoyé le message elle-même. */
export const markSent = mutation({
  args: { id: v.id("emails") },
  handler: async (ctx, { id }) => {
    const mail = await ctx.db.get(id);
    if (mail?.kind === "acces") requireAdmin(ctx.user);
    if (mail && mail.status !== "envoye") await ctx.db.patch(id, { status: "envoye", sentAt: Date.now(), error: undefined });
    return null;
  },
});
