/** Factures et avoirs : liste, fiche, émission, envoi, relance, paiement. Une facture émise ne change jamais : elle se corrige par un avoir. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { fail, mutation, query, type UserMutationCtx } from "./lib/functions";
import { log, must, optional } from "./model/core";
import { creditInvoice, emailInvoice, issueInvoice, payInvoice, unpayInvoice } from "./model/engine";
import { canEmail, portalUrl } from "./model/mail";
import { companyOf, settingsOf } from "./model/settings";
import { mailWay, type MailWay } from "./quotes";
import { vPayMethod } from "./schema";

const WHAT = "Cette facture";
const me = (ctx: UserMutationCtx) => ({ by: "equipe" as const, userId: ctx.user._id });

export interface InvoiceRow {
  _id: Id<"invoices">;
  number?: string;
  kind: Doc<"invoices">["kind"];
  status: Doc<"invoices">["status"];
  client: string;
  eventName: string;
  amountCents: number;
  /** Ce qui reste à recevoir, avoirs déduits. */
  owedCents: number;
  issueOn: string;
  dueOn: string;
  paidOn?: string;
  remindedAt?: number;
  mail: MailWay;
}

export const list = query({
  args: {},
  handler: async (ctx): Promise<InvoiceRow[]> => {
    const all = await ctx.db.query("invoices").collect();
    const credit = new Map<string, number>();
    for (const i of all) if (i.kind === "avoir" && i.status === "emise" && i.refInvoiceId) credit.set(i.refInvoiceId, (credit.get(i.refInvoiceId) ?? 0) + i.amountCents);
    const [clients, events] = await Promise.all([
      Promise.all([...new Set(all.map((i) => i.clientId))].map((id) => ctx.db.get(id))).then((l) => new Map(l.flatMap((c) => (c ? [[c._id as string, c] as const] : [])))),
      Promise.all([...new Set(all.map((i) => i.eventId))].map((id) => ctx.db.get(id))).then((l) => new Map(l.flatMap((e) => (e ? [[e._id as string, e] as const] : [])))),
    ]);
    return all.map((i) => {
      const client = clients.get(i.clientId) ?? null;
      return {
        _id: i._id, number: i.number, kind: i.kind, status: i.status, client: i.clientSnapshot?.name ?? client?.name ?? "Client supprimé", eventName: events.get(i.eventId)?.name ?? "", amountCents: i.amountCents, owedCents: i.amountCents + (credit.get(i._id) ?? 0),
        issueOn: i.issueOn, dueOn: i.dueOn, paidOn: i.paidOn, remindedAt: i.remindedAt, mail: mailWay(client),
      };
    });
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("invoices", a.id);
    const invoice = id ? await ctx.db.get(id) : null;
    if (!id || !invoice) return null;
    const [client, event, quote, ref, siblings, s, mails] = await Promise.all([
      ctx.db.get(invoice.clientId), ctx.db.get(invoice.eventId), ctx.db.get(invoice.quoteId), invoice.refInvoiceId ? ctx.db.get(invoice.refInvoiceId) : null,
      ctx.db.query("invoices").withIndex("by_event", (q) => q.eq("eventId", invoice.eventId)).collect(), settingsOf(ctx),
      ctx.db.query("emails").withIndex("by_event", (q) => q.eq("eventId", invoice.eventId)).collect(),
    ]);
    const credits = siblings.filter((i) => i.kind === "avoir" && i.refInvoiceId === id);
    const sum = (l: Doc<"invoices">[]) => l.reduce((x, i) => x + i.amountCents, 0);
    const mine = mails.filter((m) => m.invoiceId === id).sort((x, y) => y.createdAt - x.createdAt);
    return {
      invoice, client, event: event ? { _id: event._id, name: event.name, date: event.date, status: event.status } : null, quote: quote ? { _id: quote._id, number: quote.number } : null,
      ref: ref ? { _id: ref._id, number: ref.number, issueOn: ref.issueOn, status: ref.status } : null, credits: credits.map((c) => ({ _id: c._id, number: c.number, amountCents: c.amountCents, status: c.status })),
      owedCents: invoice.amountCents + sum(credits.filter((c) => c.status === "emise")), creditableCents: invoice.kind === "avoir" || invoice.status === "prevue" || invoice.status === "annulee" ? 0 : invoice.amountCents + sum(credits.filter((c) => c.status !== "annulee")),
      company: companyOf(s), link: quote ? portalUrl(quote.token) : "", mail: mailWay(client), sentAt: mine.find((m) => m.status !== "echec")?.createdAt ?? null, unsent: mine.find((m) => m.status === "manuel" || m.status === "echec") ?? null,
    };
  },
});

/** Émet une facture prévue avant sa date. `send` : elle part aussi au client. */
export const issue = mutation({
  args: { id: v.id("invoices"), send: v.boolean() },
  handler: async (ctx, { id, send }): Promise<MailWay> => {
    await issueInvoice(ctx, id, me(ctx));
    if (send) await emailInvoice(ctx, id, false);
    return mailWay(await ctx.db.get((await must(ctx, id, WHAT)).clientId));
  },
});

const mailer = (reminder: boolean) =>
  mutation({
    args: { id: v.id("invoices") },
    handler: async (ctx, { id }): Promise<MailWay> => {
      const i = await must(ctx, id, WHAT);
      if (i.status === "prevue") throw fail("Émettez d'abord cette facture.");
      if (reminder && (i.status !== "emise" || i.kind === "avoir")) throw fail("Cette facture n'attend pas de paiement.");
      const client = await ctx.db.get(i.clientId);
      if (!canEmail(client)) throw fail("Ce client n'a pas d'adresse e-mail. Copiez le lien et envoyez-le vous-même.");
      if (!(await emailInvoice(ctx, id, reminder))) throw fail("Cette facture n'a pas pu être préparée pour l'envoi.");
      if (reminder) await ctx.db.patch(id, { remindedAt: Date.now() });
      await log(ctx, { kind: reminder ? "relance" : "facture", text: `${reminder ? "Relance pour" : "Envoi de"} ${i.number}`, ...me(ctx), eventId: i.eventId, clientId: i.clientId });
      return mailWay(client);
    },
  });
export const send = mailer(false);
export const remind = mailer(true);

/** Marque une facture payée, ou un avoir remboursé. */
export const pay = mutation({
  args: { id: v.id("invoices"), on: v.string(), by: vPayMethod },
  handler: async (ctx, { id, on, by }): Promise<null> => {
    await payInvoice(ctx, id, { on, by }, me(ctx));
    return null;
  },
});

/** Un paiement saisi par erreur. */
export const unpay = mutation({
  args: { id: v.id("invoices") },
  handler: async (ctx, { id }): Promise<null> => {
    await unpayInvoice(ctx, id, me(ctx));
    return null;
  },
});

export const credit = mutation({
  args: { id: v.id("invoices"), cents: v.number(), reason: v.optional(v.string()), redo: v.boolean() },
  handler: (ctx, { id, cents, reason, redo }): Promise<Id<"invoices">> => creditInvoice(ctx, id, { cents, reason: optional(reason, 200), redo }, me(ctx)),
});
