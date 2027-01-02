/**
 * L'espace client : la page que le client ouvre par son lien secret (`quotes.token`). Aucune connexion, donc chaque appel vérifie le lien,
 * chaque geste est limité, et la page ne reçoit que ce que le client a le droit de lire : jamais un coût, une marge, un prestataire, une
 * note ou un identifiant interne.
 *
 * Preuve de signature : nom, date, empreinte du document lu, adresse IP et navigateur. L'adresse IP est celle que Convex constate pour la
 * connexion du navigateur (`ctx.meta`), jamais un en-tête ou un argument envoyé par la page. Elle désigne un accès internet, pas une
 * personne (box partagée, VPN). Le navigateur, lui, est déclaré par l'appareil : c'est un indice, pas une preuve.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { explode } from "../shared/catalog";
import { longDay } from "../shared/dates";
import { DECOR_STYLES, ROOMS } from "../shared/labels";
import { formatCents } from "../shared/money";
import { MAX_FILE, saveFile } from "./files";
import { isSecretToken, sha256Hex } from "./lib/authCore";
import { fail, publicAction, publicMutation, publicQuery, query } from "./lib/functions";
import { catalogMap, clean, limit, log, occupancy, optional, todayParis } from "./model/core";
import { acceptAmendment, amendmentChanges, closeQuote, emailInvoice, quoteHash, same, signQuote, tickTask } from "./model/engine";
import { canEmail, mailReady, portalUrl, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";

const HOUR = 3_600_000;
/** Deux ouvertures à moins d'une demi-heure comptent pour une seule lecture. */
const VIEW_GAP_MS = 30 * 60_000;
const MAX_OUTSIDE_GUESTS = 2000;
const CLIENT = { by: "client" } as const;

// ------------------------------------------------------------------------------------------------ lecture

const quoteOf = async (ctx: QueryCtx, token: string): Promise<Doc<"quotes"> | null> => (isSecretToken(token) ? ctx.db.query("quotes").withIndex("by_token", (q) => q.eq("token", token)).unique() : null);
const amendmentHash = (a: Doc<"amendments">): Promise<string> => sha256Hex(JSON.stringify([a.number, a.before, a.after]));
const inventoryHash = (i: Doc<"inventories">): Promise<string> => sha256Hex(JSON.stringify([i.phase, i.rooms]));
/** Un état des lieux se signe quand toutes les pièces sont vérifiées et chaque problème décrit. */
const inventoryReady = (i: Doc<"inventories">): boolean => ROOMS.every((r) => i.rooms.some((x) => x.key === r.key && (x.state === "ok" || !!x.note)));
const signer = (s: Doc<"quotes">["signature"]) => (s ? { name: s.name, at: s.at, way: s.way, hash: s.hash } : undefined);
/** Le client ne choisit un style que si sa réservation comprend une décoration de table (même règle que le dossier). */
const DECOR = /décoration de table/i;

async function contactOf(ctx: QueryCtx) {
  const s = await settingsOf(ctx);
  return { companyName: s.companyName, ownerName: s.ownerName, email: s.email, phone: s.phone, website: s.website, address: [s.address, `${s.postalCode} ${s.city}`.trim()].filter(Boolean).join(", ") };
}

/** La modification partait d'un dossier qui a changé depuis : `acceptAmendment` la refuserait. */
const isStale = (e: Doc<"events">, { before: b, after }: Doc<"amendments">): boolean =>
  e.totalCents !== b.totalCents || e.date !== b.date || e.guests !== b.guests || e.discountCents !== b.discountCents || !same(e.lines, b.lines) || (after.date !== e.date && after.date < todayParis());
const newSlotTaken = async (ctx: QueryCtx, event: Doc<"events">, { after }: Doc<"amendments">): Promise<boolean> => {
  const slot = { date: after.date, startTime: after.startTime ?? event.startTime, endTime: after.endTime ?? event.endTime };
  if (slot.date === event.date && slot.startTime === event.startTime && slot.endTime === event.endTime) return false;
  return (await occupancy(ctx, { ...slot, venue: event.venue, exceptEventId: event._id })).confirmed.length > 0;
};

async function viewOf(ctx: QueryCtx, q: Doc<"quotes">) {
  const [client, event, settings, items, contact] = await Promise.all([ctx.db.get(q.clientId), q.eventId ? ctx.db.get(q.eventId) : null, settingsOf(ctx), catalogMap(ctx), contactOf(ctx)]);
  /** Une formule se détaille en éléments. Ceux qui sont internes (charges du lieu) ne se montrent pas. */
  const lineView = (l: Doc<"quotes">["lines"][number]) => ({
    name: l.name, description: l.description, unit: l.unit, qty: l.qty, priceCents: l.priceCents,
    includes: ((l.itemId && items.get(l.itemId)?.components) || []).flatMap((c) => {
      const it = items.get(c.itemId);
      return it && !it.internal ? [{ name: it.name, qty: c.qty }] : [];
    }),
  });
  const quote = {
    number: q.number, status: q.status, hash: await quoteHash(q), sentAt: q.sentAt, validUntil: q.validUntil, message: q.message,
    eventName: q.eventName, eventType: q.eventType, eventDate: q.eventDate, startTime: q.startTime, endTime: q.endTime, guests: q.guests, venue: q.venue, venueAddress: q.venueAddress,
    lines: q.lines.map(lineView), discountCents: q.discountCents, totalCents: q.totalCents, vatMode: q.vatMode, vatRateBp: q.vatRateBp, depositPct: q.depositPct, balanceDays: q.balanceDays, cautionCents: q.cautionCents,
    clauses: q.clauses.map((c) => ({ title: c.title, body: c.body })), company: q.company, signature: signer(q.signature), createdAt: q.createdAt,
  };
  const base = {
    state: "ok" as const, quote, contact,
    client: { name: client?.name ?? "", contactName: client?.contactName, address: client?.address ?? "", email: client?.email ?? "", phone: client?.phone, siret: client?.siret ?? "", kind: client?.kind },
    /** La date a été réservée par quelqu'un d'autre depuis l'envoi du devis. */
    taken: q.status === "envoye" && (await occupancy(ctx, { date: q.eventDate, venue: q.venue, startTime: q.startTime, endTime: q.endTime, exceptEventId: q.eventId })).confirmed.length > 0,
  };
  if (q.status !== "signe" || !event) return { ...base, event: null };

  const [amendments, invoices, steps, tasks, inventories, insuranceFile] = await Promise.all([
    ctx.db.query("amendments").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect(),
    ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect(),
    ctx.db.query("runSteps").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect(),
    ctx.db.query("tasks").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect(),
    ctx.db.query("inventories").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect(),
    event.insurance.fileId ? ctx.db.get(event.insurance.fileId) : null,
  ]);
  const pending = event.status === "confirme" ? amendments.find((a) => a.status === "envoye") : undefined;
  const planned = invoices.find((i) => i.kind === "solde" && i.status === "prevue");
  const byId = new Map(invoices.map((i) => [i._id as string, i]));
  const openCredits = (id: Id<"invoices">): number => invoices.reduce((a, i) => a + (i.kind === "avoir" && i.status === "emise" && i.refInvoiceId === id ? i.amountCents : 0), 0);
  const plainLine = (l: Doc<"quotes">["lines"][number]) => ({ name: l.name, description: l.description, unit: l.unit, qty: l.qty, priceCents: l.priceCents });
  const amendmentView = async (a: Doc<"amendments">) => ({
    number: a.number, hash: await amendmentHash(a), note: a.note, ...amendmentChanges(a), beforeCents: a.before.totalCents, afterCents: a.after.totalCents, diffCents: a.diffCents,
    guests: a.after.guests, date: a.after.date, startTime: a.after.startTime, endTime: a.after.endTime, at: a.sentAt ?? a.createdAt, signature: signer(a.signature),
  });
  return {
    ...base,
    event: {
      status: event.status, name: event.name, type: event.type, date: event.date, startTime: event.startTime, endTime: event.endTime, guests: event.guests, venue: event.venue, venueAddress: event.venueAddress,
      lines: event.lines.map(lineView), discountCents: event.discountCents, totalCents: event.totalCents,
      choices: { guests: event.choices.guests, guestsConfirmed: event.choices.guestsConfirmedAt !== undefined, style: event.choices.style, note: event.choices.note }, maxGuests: event.venue === "espace" ? settings.capacity : MAX_OUTSIDE_GUESTS,
      guestsDueOn: tasks.find((t) => t.key === "invites")?.dueOn,
      hasDecor: [...event.lines, ...explode(event.lines, items)].some((l) => DECOR.test(l.name)),
      insurance: event.venue === "espace" ? { status: event.insurance.status, fileName: insuranceFile?.name } : null,
      caution: event.caution.cents > 0 ? { cents: event.caution.cents, status: event.caution.status, keptCents: event.caution.keptCents, keptReason: event.caution.keptReason, receivedOn: event.caution.receivedOn, returnedOn: event.caution.returnedOn } : null,
      run: steps.sort((a, b) => a.order - b.order).map((s) => ({ time: s.time, label: s.label, key: s.key })),
      runReady: tasks.some((t) => t.key === "deroule" && t.doneAt !== undefined),
      cancelledAt: event.cancelledAt,
    },
    amendment: pending
      ? {
          ...(await amendmentView(pending)),
          /** Le solde après accord, s'il n'est pas encore facturé. Sinon, la différence fait l'objet d'une facture ou d'un avoir. */
          newBalanceCents: planned && planned.amountCents + pending.diffCents > 0 ? planned.amountCents + pending.diffCents : undefined,
          stale: isStale(event, pending),
          taken: await newSlotTaken(ctx, event, pending),
        }
      : null,
    accepted: await Promise.all(amendments.filter((a) => a.status === "accepte").map(amendmentView)),
    invoices: invoices
      .filter((i) => i.number || i.status !== "annulee")
      .map((i) => {
        const company = i.company ?? q.company;
        const ref = i.refInvoiceId ? byId.get(i.refInvoiceId) : undefined;
        return {
          number: i.number, kind: i.kind, status: i.status, amountCents: i.amountCents,
          /** Reste à régler : un avoir sur une facture impayée s'en déduit. */
          owedCents: i.status === "emise" && i.kind !== "avoir" ? Math.max(0, i.amountCents + openCredits(i._id)) : 0, deducted: i.kind === "avoir" && i.status === "emise" && ref?.status === "emise",
          vatMode: i.vatMode, vatRateBp: i.vatRateBp, label: i.label, issueOn: i.issueOn, dueOn: i.dueOn, paidOn: i.paidOn, paidBy: i.paidBy,
          // une facture sans coordonnées bancaires reprend celles d'aujourd'hui
          company: company.iban ? company : { ...company, iban: settings.iban, bic: settings.bic },
          client: i.clientSnapshot, refNumber: ref?.number, refDate: ref?.issueOn,
          detail: i.detail?.lines ? { lines: i.detail.lines.map(plainLine), discountCents: i.detail.discountCents ?? 0, totalCents: i.detail.totalCents ?? 0, already: i.detail.already ?? [] } : undefined,
          event: { name: i.detail?.eventName ?? q.eventName, date: i.detail?.eventDate ?? event.date }, quoteNumber: q.number,
        };
      }),
    inventories: await Promise.all(
      inventories.filter(inventoryReady).map(async (i) => ({
        phase: i.phase, hash: await inventoryHash(i), signature: signer(i.signature),
        rooms: await Promise.all(
          ROOMS.map(async (r) => {
            const x = i.rooms.find((y) => y.key === r.key)!;
            const files = await Promise.all(x.photos.map((id) => ctx.db.get(id)));
            const photos = await Promise.all(files.map((f) => (f ? ctx.storage.getUrl(f.storageId) : null)));
            return { name: r.name, state: x.state, note: x.state === "probleme" ? x.note : undefined, costCents: x.state === "probleme" ? x.costCents : undefined, photos: photos.filter((u) => u !== null) };
          }),
        ),
      })),
    ),
  };
}

type Loaded = Awaited<ReturnType<typeof viewOf>>;
export type PortalView = Loaded;
export type SignedView = Extract<Loaded, { invoices: unknown }>;
export type PortalResult = Loaded | { state: "inconnu" | "preparation"; contact: Awaited<ReturnType<typeof contactOf>> };

export const view = publicQuery({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<PortalResult> => {
    const q = await quoteOf(ctx, token);
    if (!q) return { state: "inconnu", contact: await contactOf(ctx) };
    // un brouillon ne se lit pas encore, même avec le lien d'un devis déjà envoyé puis repris
    if (q.status === "brouillon") return { state: "preparation", contact: await contactOf(ctx) };
    return viewOf(ctx, q);
  },
});

/** Ce que verra le client, brouillon compris. Réservé aux personnes connectées au hub. */
export const preview = query({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<PortalResult> => {
    const q = await quoteOf(ctx, token);
    if (!q) return { state: "inconnu", contact: await contactOf(ctx) };
    // un brouillon se montre comme il apparaîtra une fois envoyé
    return viewOf(ctx, q.status === "brouillon" ? { ...q, status: "envoye", sentAt: Date.now() } : q);
  },
});

/** Compte une lecture par le client. Une personne connectée au hub ne compte pas, un rechargement non plus. */
export const opened = publicMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<null> => {
    const q = await quoteOf(ctx, token);
    if (!q || q.status === "brouillon" || (await ctx.auth.getUserIdentity())) return null;
    const now = Date.now();
    if (now - (q.views.at(-1) ?? 0) < VIEW_GAP_MS) return null;
    await ctx.db.patch(q._id, { views: [...q.views, now].slice(-100) });
    if (!q.views.length && q.status === "envoye") await log(ctx, { kind: "lecture", text: `Devis ${q.number} ouvert par le client`, ...CLIENT, eventId: q.eventId, quoteId: q._id, clientId: q.clientId });
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ gestes

/** Le devis désigné par le lien, ou une erreur. `max` : nombre de gestes de ce type par heure. */
async function enter(ctx: MutationCtx, token: string, what: string, max: number): Promise<Doc<"quotes">> {
  const q = await quoteOf(ctx, token);
  if (!q || q.status === "brouillon") throw fail("Ce lien n'est plus valable. Demandez-en un nouveau à Aïssa Events.");
  await limit(ctx, `espace:${q._id}:${what}`, max, HOUR);
  return q;
}
async function enterEvent(ctx: MutationCtx, token: string, what: string, max: number): Promise<{ q: Doc<"quotes">; event: Doc<"events"> }> {
  const q = await enter(ctx, token, what, max);
  const event = q.status === "signe" && q.eventId ? await ctx.db.get(q.eventId) : null;
  if (!event) throw fail("Signez d'abord votre devis.");
  return { q, event };
}
const assertUpcoming = (event: Doc<"events">): void => {
  if (event.status !== "confirme" || event.date < todayParis()) throw fail("Votre événement est passé ou annulé : ce choix ne peut plus changer. Écrivez à Aïssa Events.");
};

async function signatureOf(ctx: MutationCtx, name: string) {
  const who = clean(name, 120);
  if ((who.match(/\p{L}/gu) ?? []).length < 2) throw fail("Indiquez votre prénom et votre nom.");
  const { ip, userAgent } = await ctx.meta.getRequestMetadata();
  return { name: who, way: "en_ligne" as const, ip: optional(ip ?? undefined, 64), userAgent: optional(userAgent ?? undefined, 300) };
}

const nameOf = async (ctx: MutationCtx, q: Doc<"quotes">): Promise<string> => (await ctx.db.get(q.clientId))?.name ?? "Le client";

/** Prévient Aïssa par e-mail. Sans messagerie branchée, l'activité suffit : un message à s'envoyer soi-même n'aurait pas de sens. */
async function alert(ctx: MutationCtx, q: Doc<"quotes">, subject: string, body: string): Promise<void> {
  const s = await settingsOf(ctx);
  if (!s.email || !mailReady()) return;
  const signed = q.status === "signe" && q.eventId;
  const url = `${process.env.APP_URL ?? ""}${signed ? `/evenements/${q.eventId}` : `/devis?fiche=${q._id}`}`;
  await queueEmail(ctx, { to: s.email, kind: "alerte", subject, body, action: { label: signed ? "Ouvrir le dossier" : "Ouvrir le devis", url }, quoteId: q._id, eventId: q.eventId });
}
const links = (q: Doc<"quotes">) => ({ eventId: q.eventId, quoteId: q._id, clientId: q.clientId });

export const sign = publicMutation({
  args: { token: v.string(), hash: v.string(), name: v.string(), agreed: v.boolean() },
  handler: async (ctx, a): Promise<null> => {
    const q = await enter(ctx, a.token, "signer", 10);
    if (q.status === "signe") throw fail("Ce devis est déjà signé.");
    if (q.status !== "envoye") throw fail("Ce devis ne peut plus être signé. Écrivez à Aïssa Events.");
    if (!a.agreed) throw fail("Cochez la case pour accepter le devis et le contrat.");
    if (a.hash !== (await quoteHash(q))) throw fail("Le devis a changé pendant votre lecture. Relisez-le, puis signez.");
    const { confirmed } = await occupancy(ctx, { date: q.eventDate, venue: q.venue, startTime: q.startTime, endTime: q.endTime, exceptEventId: q.eventId });
    if (confirmed.length) throw fail("Cette date vient d'être réservée. Écrivez à Aïssa Events pour en choisir une autre.");
    await signQuote(ctx, q._id, await signatureOf(ctx, a.name), CLIENT);
    return null;
  },
});

export const refuse = publicMutation({
  args: { token: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const q = await enter(ctx, a.token, "refuser", 5);
    if (q.status !== "envoye") throw fail(q.status === "signe" ? "Ce devis est déjà signé. Écrivez à Aïssa Events." : "Ce devis n'attend plus de réponse.");
    const reason = optional(a.reason, 500);
    await closeQuote(ctx, q._id, "refuse", reason, CLIENT);
    const who = await nameOf(ctx, q);
    await alert(ctx, q, `${who} ne donne pas suite au devis ${q.number}`, `${q.eventName}, ${longDay(q.eventDate)}.\n\n${reason ? `Motif : ${reason}` : "Aucun motif indiqué."}\n\nLa date est de nouveau libre. Vous pouvez proposer un autre devis.`);
    return null;
  },
});

export const ask = publicMutation({
  args: { token: v.string(), text: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const q = await enter(ctx, a.token, "question", 6);
    const text = clean(a.text, 1500);
    if (text.length < 3) throw fail("Écrivez votre question.");
    const now = Date.now();
    const request = q.requestId ? await ctx.db.get(q.requestId) : null;
    if (request) {
      await ctx.db.insert("requestMessages", { requestId: request._id, from: "client", channel: "site", body: text, at: now });
      await ctx.db.patch(request._id, { lastMessageAt: now });
    }
    const client = await ctx.db.get(q.clientId);
    const who = client?.name ?? "Le client";
    await log(ctx, { kind: "question", text: `Question de ${who} : « ${text.replace(/\s+/g, " ")} »`, ...CLIENT, ...links(q), requestId: request?._id });
    const reach = [client?.phone, client?.email].filter(Boolean).join(", ");
    await alert(ctx, q, `${who} vous pose une question`, `${q.eventName}, devis ${q.number}.\n\n${text}${reach ? `\n\nPour répondre : ${reach}.` : ""}`);
    return null;
  },
});

/** La modification en attente que le client a sous les yeux. */
async function pendingAmendment(ctx: MutationCtx, event: Doc<"events">, hash: string): Promise<Doc<"amendments">> {
  const a = (await ctx.db.query("amendments").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect()).find((x) => x.status === "envoye");
  if (!a) throw fail("Cette modification n'attend plus de réponse.");
  if (hash !== (await amendmentHash(a))) throw fail("La modification a changé pendant votre lecture. Relisez-la, puis répondez.");
  return a;
}

export const accept = publicMutation({
  args: { token: v.string(), hash: v.string(), name: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "modification", 10);
    assertUpcoming(event);
    const am = await pendingAmendment(ctx, event, a.hash);
    if (isStale(event, am)) throw fail("Votre dossier a changé depuis l'envoi de cette modification. Écrivez à Aïssa Events, qui vous en enverra une nouvelle.");
    if (await newSlotTaken(ctx, event, am)) throw fail("Le nouvel horaire vient d'être réservé. Écrivez à Aïssa Events pour en choisir un autre.");
    const sig = await signatureOf(ctx, a.name);
    const before = new Set((await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect()).map((i) => i._id));
    await acceptAmendment(ctx, am._id, sig, CLIENT);
    for (const i of await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect()) if (!before.has(i._id) && i.kind === "complement") await emailInvoice(ctx, i._id, false);
    // `acceptAmendment` prévient Aïssa ; ici, le client reçoit la trace de son accord
    const client = await ctx.db.get(q.clientId);
    if (canEmail(client)) await queueEmail(ctx, { to: client.email, toName: client.name, kind: "modification", subject: "Votre modification est enregistrée", body: `Bonjour ${client.contactName ?? client.name},\n\nVotre accord sur la modification ${am.number} est enregistré. Le nouveau total est de ${formatCents(am.after.totalCents)}.\n\nMerci,\nAïssa`, action: { label: "Ouvrir mon espace client", url: portalUrl(q.token) }, quoteId: q._id, eventId: event._id });
    return null;
  },
});

export const decline = publicMutation({
  args: { token: v.string(), hash: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "modification", 10);
    const am = await pendingAmendment(ctx, event, a.hash);
    const reason = optional(a.reason, 500);
    await ctx.db.patch(am._id, { status: "refuse", decidedAt: Date.now(), refusedReason: reason });
    // le nombre annoncé était à l'origine de la modification : le client le confirmera de nouveau
    if (event.choices.guests !== undefined && event.choices.guests !== event.guests) await ctx.db.patch(event._id, { choices: { ...event.choices, guests: undefined, guestsConfirmedAt: undefined } });
    const who = await nameOf(ctx, q);
    await log(ctx, { kind: "modification", text: `Modification ${am.number} refusée par ${who}${reason ? ` : « ${reason} »` : ""}`, ...CLIENT, ...links(q) });
    await alert(ctx, q, `${who} refuse la modification ${am.number}`, `${event.name}, ${longDay(event.date)}.\n\n${reason ? `Motif : ${reason}` : "Aucun motif indiqué."}\n\nLe devis signé reste valable, rien ne change.`);
    return null;
  },
});

export const guests = publicMutation({
  args: { token: v.string(), guests: v.number() },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "invites", 10);
    assertUpcoming(event);
    const max = event.venue === "espace" ? (await settingsOf(ctx)).capacity : MAX_OUTSIDE_GUESTS;
    if (!Number.isInteger(a.guests) || a.guests < 1) throw fail("Indiquez un nombre d'invités.");
    if (a.guests > max) throw fail(event.venue === "espace" ? `L'Espace Events accueille ${max} personnes au maximum.` : `Indiquez ${max} invités au maximum.`);
    if ((await ctx.db.query("amendments").withIndex("by_event", (x) => x.eq("eventId", event._id)).collect()).some((x) => x.status === "envoye")) throw fail("Répondez d'abord à la modification en attente.");
    const equal = a.guests === event.guests;
    const had = event.choices.guests ?? (event.choices.guestsConfirmedAt ? event.guests : undefined);
    if (had === a.guests && (!equal || event.choices.guestsConfirmedAt)) return null;
    await ctx.db.patch(event._id, { choices: { ...event.choices, guests: equal ? undefined : a.guests, guestsConfirmedAt: Date.now() } });
    // un autre nombre n'est définitif qu'après l'accord du client sur la modification
    await tickTask(ctx, event._id, "invites", equal);
    const who = await nameOf(ctx, q);
    await log(ctx, { kind: "invites", text: equal ? `${who} confirme ${a.guests} invités` : `${who} annonce ${a.guests} invités au lieu de ${event.guests}`, ...CLIENT, ...links(q) });
    await alert(ctx, q, equal ? `${who} confirme ${a.guests} invités` : `${who} annonce ${a.guests} invités au lieu de ${event.guests}`, `${event.name}, ${longDay(event.date)}.\n\n${equal ? "Ce nombre est celui du devis : rien à changer." : "Préparez une modification depuis le dossier : le devis et les commandes suivront après l'accord du client."}`);
    return null;
  },
});

export const style = publicMutation({
  args: { token: v.string(), style: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "style", 10);
    assertUpcoming(event);
    if (!(DECOR_STYLES as readonly string[]).includes(a.style)) throw fail("Choisissez une ambiance dans la liste.");
    const note = optional(a.note, 500);
    if (event.choices.style === a.style && event.choices.note === note) return null;
    await ctx.db.patch(event._id, { choices: { ...event.choices, style: a.style, note } });
    const who = await nameOf(ctx, q);
    await log(ctx, { kind: "style", text: `${who} choisit le style ${a.style}${note ? ` : « ${note} »` : ""}`, ...CLIENT, ...links(q) });
    await alert(ctx, q, `${who} choisit le style ${a.style}`, `${event.name}, ${longDay(event.date)}.${note ? `\n\n${note}` : ""}`);
    return null;
  },
});

export const signInventory = publicMutation({
  args: { token: v.string(), phase: v.union(v.literal("entree"), v.literal("sortie")), hash: v.string(), name: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "etat", 10);
    if (event.status !== "confirme" && event.status !== "termine") throw fail("Cet état des lieux ne peut plus être signé.");
    const inv = await ctx.db.query("inventories").withIndex("by_event", (x) => x.eq("eventId", event._id).eq("phase", a.phase)).first();
    if (!inv || !inventoryReady(inv)) throw fail("Cet état des lieux n'est pas encore prêt.");
    if (inv.signature) throw fail("Cet état des lieux est déjà signé.");
    const hash = await inventoryHash(inv);
    if (a.hash !== hash) throw fail("L'état des lieux a changé pendant votre lecture. Relisez-le, puis signez.");
    const sig = await signatureOf(ctx, a.name);
    await ctx.db.patch(inv._id, { signature: { ...sig, at: Date.now(), hash } });
    const label = a.phase === "entree" ? "d'entrée" : "de sortie";
    await log(ctx, { kind: "etat_des_lieux", text: `État des lieux ${label} signé par ${sig.name}`, ...CLIENT, ...links(q) });
    await alert(ctx, q, `${sig.name} a signé l'état des lieux ${label}`, `${event.name}, ${longDay(event.date)}.${a.phase === "sortie" && event.caution.status === "recue" ? "\n\nVous pouvez maintenant rendre la caution." : ""}`);
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ attestation d'assurance

const assertInsurance = (event: Doc<"events">): void => {
  assertUpcoming(event);
  if (event.venue !== "espace") throw fail("Aucune attestation n'est demandée pour votre événement.");
  if (event.insurance.status === "verifiee") throw fail("Votre attestation est déjà vérifiée.");
};

/** Adresse d'envoi à usage unique : seulement avec un lien valable et quand une attestation est attendue. */
export const uploadUrl = publicMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<string> => {
    assertInsurance((await enterEvent(ctx, token, "fichier", 8)).event);
    return ctx.storage.generateUploadUrl();
  },
});

/** Le vrai type d'un fichier, lu dans ses premiers octets : le type annoncé par l'appareil ne suffit pas. */
export function sniff(head: Uint8Array): RegExp | null {
  const text = String.fromCharCode(...head);
  if (text.includes("%PDF-")) return /^application\/pdf$/;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return /^image\/jpeg$/;
  if (text.startsWith("\x89PNG\r\n")) return /^image\/png$/;
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return /^image\/webp$/;
  if (text.slice(4, 8) === "ftyp" && /^(hei|hev|mif|msf)/.test(text.slice(8, 12))) return /^image\/hei[cf]$/;
  return null;
}

export const depositInsurance = publicAction({
  args: { token: v.string(), storageId: v.id("_storage"), name: v.string() },
  handler: async (ctx, a): Promise<null> => {
    await ctx.runQuery(internal.portal.mayDeposit_, { token: a.token, storageId: a.storageId });
    const blob = await ctx.storage.get(a.storageId);
    if (!blob) throw fail("Le fichier n'est pas arrivé. Réessayez.");
    const type = sniff(new Uint8Array(await blob.slice(0, 1024).arrayBuffer()));
    const problem = blob.size > MAX_FILE ? "Ce fichier dépasse 10 Mo. Choisissez-en un plus léger." : !type?.test(blob.type) ? "Ce fichier n'est ni une photo ni un PDF. Choisissez-en un autre." : null;
    if (problem) {
      await ctx.storage.delete(a.storageId);
      throw fail(problem);
    }
    await ctx.runMutation(internal.portal.insurance_, a);
    return null;
  },
});

/** Refuse aussi un fichier déjà rangé dans le hub : il pourrait appartenir à quelqu'un d'autre. */
export const mayDeposit_ = internalQuery({
  args: { token: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, { token, storageId }): Promise<null> => {
    const q = await quoteOf(ctx, token);
    const event = q?.status === "signe" && q.eventId ? await ctx.db.get(q.eventId) : null;
    if (!event) throw fail("Ce lien n'est plus valable. Demandez-en un nouveau à Aïssa Events.");
    assertInsurance(event);
    if (await ctx.db.query("files").withIndex("by_storage", (x) => x.eq("storageId", storageId)).first()) throw fail("Ce fichier est déjà enregistré.");
    return null;
  },
});

export const insurance_ = internalMutation({
  args: { token: v.string(), storageId: v.id("_storage"), name: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const { q, event } = await enterEvent(ctx, a.token, "attestation", 8);
    assertInsurance(event);
    const fileId: Id<"files"> = await saveFile(ctx, { storageId: a.storageId, name: a.name, by: "client", eventId: event._id });
    await ctx.db.patch(event._id, { insurance: { status: "deposee", fileId } });
    const who = await nameOf(ctx, q);
    await log(ctx, { kind: "assurance", text: `Attestation d'assurance déposée par ${who}`, ...CLIENT, ...links(q) });
    await alert(ctx, q, `${who} a déposé son attestation d'assurance`, `${event.name}, ${longDay(event.date)}.\n\nVérifiez-la dans le dossier, onglet Espace Events.`);
    return null;
  },
});
