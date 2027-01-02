/**
 * Messages sortants. `queueEmail` les range dans `emails` ; `outbox.ts` les envoie quinze secondes plus tard, le temps d'annuler.
 * Sans messagerie configurée (`RESEND_API_KEY`, `EMAIL_FROM`), le message reste « à envoyer à la main » et l'écran le dit.
 */
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const SEND_DELAY_MS = 15_000;
export const mailReady = (): boolean => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM && !!process.env.APP_URL;

export interface EmailInput {
  to: string;
  toName?: string;
  subject: string;
  body: string;
  kind: string;
  action?: { label: string; url: string };
  requestId?: Id<"requests">;
  quoteId?: Id<"quotes">;
  eventId?: Id<"events">;
  invoiceId?: Id<"invoices">;
  orderId?: Id<"orders">;
  /** Part tout de suite : réservé aux liens d'accès. */
  now?: boolean;
}

export async function queueEmail(ctx: MutationCtx, { now, ...input }: EmailInput): Promise<Id<"emails">> {
  const ready = mailReady();
  // sans messagerie, un lien d'accès se copie à l'écran : il n'a rien à faire ici en clair
  const id = await ctx.db.insert("emails", { ...input, action: !ready && input.kind === "acces" ? undefined : input.action, status: ready ? "attente" : "manuel", createdAt: Date.now() });
  if (ready) await ctx.scheduler.runAfter(now ? 0 : SEND_DELAY_MS, internal.outbox.send, { id });
  return id;
}

/** Adresse de l'espace client. */
export const portalUrl = (token: string): string => `${process.env.APP_URL ?? ""}/espace/${token}`;
/** Un client sans adresse e-mail ne peut pas recevoir de message : l'appelant propose alors de copier le lien. */
export const canEmail = (c: Pick<Doc<"clients">, "email"> | null | undefined): c is Doc<"clients"> & { email: string } => !!c?.email;
