/** Demandes : boîte de réception, réponses, visites, classement. L'arrivée depuis le site est dans `intake.ts`. */
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { nextDays, phoneKey } from "../shared/contact";
import { addDays, isDay, isTime, longDay, weekday, type Day } from "../shared/dates";
import { checkContact, clientForRequest, findClient } from "./clients";
import { fail, mutation, query, type UserMutationCtx } from "./lib/functions";
import { clean, log, must, occupancy, optional, overlaps, todayParis } from "./model/core";
import { mailReady, queueEmail } from "./model/mail";
import { settingsOf } from "./model/settings";

const MAX_BODY = 8000;
/** email : part du hub. main : envoyée ailleurs et notée ici. */
const vWay = v.union(v.literal("email"), v.literal("whatsapp"), v.literal("telephone"), v.literal("main"));
type Way = "email" | "whatsapp" | "telephone" | "main";

// ------------------------------------------------------------------------------------------------ lecture

export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("requests").withIndex("by_last").order("desc").take(500);
    return Promise.all(
      rows.map(async (r) => {
        const last = (await ctx.db.query("requestMessages").withIndex("by_request", (q) => q.eq("requestId", r._id)).order("desc").take(10)).find((m) => m.channel !== "note");
        return { _id: r._id, name: r.name, company: r.company, email: r.email, phone: r.phone, eventType: r.eventType, eventDate: r.eventDate, source: r.source, status: r.status, archived: r.archivedAt !== undefined, lastMessageAt: r.lastMessageAt, preview: (last?.body ?? r.wish ?? "").replace(/\s+/g, " ").slice(0, 140), mine: last?.from === "agence" };
      }),
    );
  },
});

const visitsOf = async (ctx: QueryCtx | MutationCtx, id: Id<"requests">) => (await ctx.db.query("events").withIndex("by_request", (q) => q.eq("requestId", id)).collect()).filter((e) => e.kind === "visite" && e.status !== "annule").sort((a, b) => a.date.localeCompare(b.date));

/** Le devis le plus récent né de cette demande, annulés exclus. */
async function quoteOf(ctx: QueryCtx | MutationCtx, r: Doc<"requests">): Promise<Doc<"quotes"> | null> {
  const linked = r.quoteId ? await ctx.db.get(r.quoteId) : null;
  if (linked && linked.status !== "annule") return linked;
  if (!r.clientId) return null;
  const mine = await ctx.db.query("quotes").withIndex("by_client", (q) => q.eq("clientId", r.clientId!)).collect();
  return mine.filter((q) => q.requestId === r._id && q.status !== "annule").sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

const brief = (e: Doc<"events">) => ({ _id: e._id, kind: e.kind, name: e.name, startTime: e.startTime, endTime: e.endTime });

/** Ce qui se passe déjà ce jour-là à l'Espace Events : événements confirmés, options, visites. */
async function dayAt(ctx: QueryCtx, slot: { date: Day; startTime?: string; endTime?: string }) {
  const { confirmed, options } = await occupancy(ctx, { ...slot, venue: "espace" });
  const visits = (await ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", slot.date)).collect()).filter((e) => e.kind === "visite" && e.status !== "annule" && overlaps(slot, e));
  return { confirmed: confirmed.map(brief), options: options.map(brief), visits: visits.map(brief) };
}

/** `id` vient de l'adresse : un lien ancien ou abîmé rend `null`. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const requestId = ctx.db.normalizeId("requests", id);
    const request = requestId ? await ctx.db.get(requestId) : null;
    if (!request || !requestId) return null;
    const [messages, visits, quote, settings] = await Promise.all([ctx.db.query("requestMessages").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect(), visitsOf(ctx, requestId), quoteOf(ctx, request), settingsOf(ctx)]);
    const client = request.clientId ? await ctx.db.get(request.clientId) : null;
    const known = client ?? (await findClient(ctx, request));
    return {
      request,
      messages: await Promise.all(
        messages.map(async (m) => {
          const mail = m.emailId ? await ctx.db.get(m.emailId) : null;
          return { ...m, mail: mail ? { _id: mail._id, status: mail.status, error: mail.error, subject: mail.subject, to: mail.to } : null };
        }),
      ),
      visits: visits.map((e) => ({ _id: e._id, date: e.date, startTime: e.startTime, endTime: e.endTime, status: e.status })),
      quote: quote ? { _id: quote._id, number: quote.number, status: quote.status, totalCents: quote.totalCents } : null,
      client: known ? { _id: known._id, name: known.name, linked: !!client } : null,
      day: request.eventDate ? await dayAt(ctx, { date: request.eventDate }) : null,
      mailReady: mailReady(),
      sign: { owner: settings.ownerName, company: settings.companyName, phone: settings.phone, address: [settings.address, `${settings.postalCode} ${settings.city}`.trim()].filter(Boolean).join(", ") },
    };
  },
});

/** Un créneau de visite est-il libre ? */
export const visitCheck = query({
  args: { date: v.string(), startTime: v.string(), endTime: v.string() },
  handler: async (ctx, a) => (isDay(a.date) && isTime(a.startTime) && isTime(a.endTime) ? dayAt(ctx, a) : null),
});

const SLOT_HOURS = ["16:00", "10:00", "14:00"];
/** Quatre créneaux libres dans les deux semaines, un par jour. Jamais un dimanche, ni un jour d'événement confirmé. */
export const visitSlots = query({
  args: {},
  handler: async (ctx): Promise<{ date: Day; startTime: string }[]> => {
    const today = todayParis();
    const events = (await ctx.db.query("events").withIndex("by_date", (q) => q.gt("date", today).lte("date", addDays(today, 14))).collect()).filter((e) => e.status !== "annule");
    const out: { date: Day; startTime: string }[] = [];
    for (const date of nextDays(today, 14)) {
      const day = events.filter((e) => e.date === date);
      if (weekday(date) === 0 || day.some((e) => e.kind === "evenement" && e.venue === "espace" && e.status !== "option")) continue;
      const startTime = SLOT_HOURS.find((h) => !day.some((e) => overlaps({ startTime: h, endTime: addMinutes(h, 45) }, e)));
      if (startTime) out.push({ date, startTime });
      if (out.length === 4) break;
    }
    return out;
  },
});

// ------------------------------------------------------------------------------------------------ saisie

const fields = {
  name: v.string(), company: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()),
  eventType: v.string(), eventDate: v.optional(v.string()), guests: v.optional(v.number()), wish: v.optional(v.string()),
};
function cleaned(a: ObjectType<typeof fields>) {
  const company = optional(a.company, 120);
  const name = clean(a.name, 120) || company;
  if (!name) throw fail("Indiquez le nom de la personne.");
  const contact = checkContact(a);
  if (!contact.email && !contact.phone) throw fail("Ajoutez un téléphone ou une adresse e-mail pour pouvoir répondre.");
  const eventType = clean(a.eventType, 120);
  if (!eventType) throw fail("Choisissez le type d'événement.");
  if (a.eventDate && !isDay(a.eventDate)) throw fail("La date de l'événement n'est pas valable.");
  if (a.guests !== undefined && (!Number.isInteger(a.guests) || a.guests < 1 || a.guests > 5000)) throw fail("Le nombre d'invités n'est pas valable.");
  return { name, company, ...contact, eventType, eventDate: a.eventDate || undefined, guests: a.guests, wish: optional(a.wish, 500) };
}

export const create = mutation({
  args: { ...fields, source: v.union(v.literal("telephone"), v.literal("whatsapp"), v.literal("calendly"), v.literal("manuel")), message: v.optional(v.string()) },
  handler: async (ctx, { source, message, ...a }): Promise<Id<"requests">> => {
    const doc = cleaned(a);
    const now = Date.now();
    const id = await ctx.db.insert("requests", { ...doc, status: "nouveau", source, details: [], receivedAt: now, lastMessageAt: now });
    const body = clean(message, MAX_BODY);
    if (body) await ctx.db.insert("requestMessages", { requestId: id, from: "client", channel: source === "whatsapp" ? "whatsapp" : "telephone", body, at: now, userId: ctx.user._id });
    await log(ctx, { kind: "demande", text: `Demande de ${doc.name} enregistrée`, by: "equipe", userId: ctx.user._id, requestId: id });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("requests"), ...fields },
  handler: async (ctx, { id, ...a }): Promise<null> => {
    await must(ctx, id, "Cette demande");
    await ctx.db.patch(id, cleaned(a));
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ réponse

const subjectOf = (r: Doc<"requests">, company: string): string => (r.eventDate ? `Votre événement du ${longDay(r.eventDate)}` : `Votre demande à ${company}`);

/** Ajoute la réponse au fil, et l'envoie si elle part par e-mail. */
async function say(ctx: UserMutationCtx, r: Doc<"requests">, body: string, way: Way, subject?: string): Promise<void> {
  const text = clean(body, MAX_BODY);
  if (!text) throw fail("Écrivez votre réponse.");
  const now = Date.now();
  let emailId: Id<"emails"> | undefined;
  if (way === "email") {
    if (!r.email) throw fail("Cette personne n'a pas laissé d'adresse e-mail.");
    emailId = await queueEmail(ctx, { to: r.email, toName: r.name, subject: subject ?? subjectOf(r, (await settingsOf(ctx)).companyName), body: text, kind: "reponse", requestId: r._id });
  }
  if (way === "whatsapp" && !phoneKey(r.phone)) throw fail("Cette personne n'a pas laissé de téléphone.");
  await ctx.db.insert("requestMessages", { requestId: r._id, from: "agence", channel: way === "main" ? "email" : way, body: text, at: now, emailId, userId: ctx.user._id });
  await ctx.db.patch(r._id, { lastMessageAt: now });
}

/** Une demande signée, classée ou déjà en devis garde son état quand on lui écrit. */
const moveTo = (r: Doc<"requests">, next: "repondu" | "visite"): Doc<"requests">["status"] => (r.status === "nouveau" || r.status === "repondu" || (r.status === "visite" && next === "visite") ? next : r.status);

export const reply = mutation({
  args: { id: v.id("requests"), body: v.string(), way: vWay },
  handler: async (ctx, { id, body, way }): Promise<null> => {
    const r = await must(ctx, id, "Cette demande");
    await say(ctx, r, body, way);
    await ctx.db.patch(id, { status: moveTo(r, "repondu") });
    await log(ctx, { kind: "demande", text: `Réponse à ${r.name}`, by: "equipe", userId: ctx.user._id, requestId: id, clientId: r.clientId });
    return null;
  },
});

export const note = mutation({
  args: { id: v.id("requests"), body: v.string() },
  handler: async (ctx, { id, body }): Promise<null> => {
    await must(ctx, id, "Cette demande");
    const text = clean(body, MAX_BODY);
    if (!text) throw fail("Écrivez votre note.");
    await ctx.db.insert("requestMessages", { requestId: id, from: "agence", channel: "note", body: text, at: Date.now(), userId: ctx.user._id });
    return null;
  },
});

export const removeNote = mutation({
  args: { id: v.id("requestMessages") },
  handler: async (ctx, { id }): Promise<null> => {
    const m = await must(ctx, id, "Cette note");
    if (m.channel !== "note") throw fail("Seule une note interne peut être supprimée.");
    await ctx.db.delete(id);
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ visite

function addMinutes(time: string, n: number): string {
  const total = Math.min(23 * 60 + 59, Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + n);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** La visite entre au calendrier. Sans message (`way` absent), elle est déjà convenue de vive voix : elle est donc confirmée. */
export const proposeVisit = mutation({
  args: { id: v.id("requests"), date: v.string(), startTime: v.string(), endTime: v.string(), body: v.optional(v.string()), way: v.optional(vWay) },
  handler: async (ctx, a): Promise<Id<"events">> => {
    const r = await must(ctx, a.id, "Cette demande");
    if (!isDay(a.date) || a.date < todayParis()) throw fail("Choisissez une date à venir.");
    if (!isTime(a.startTime) || !isTime(a.endTime) || a.endTime <= a.startTime) throw fail("L'heure de fin doit suivre l'heure de début.");
    const eventId = await ctx.db.insert("events", {
      kind: "visite", status: a.way ? "option" : "confirme", name: `Visite, ${r.company ?? r.name}`, clientId: r.clientId, requestId: r._id, type: "Visite", date: a.date, startTime: a.startTime, endTime: a.endTime, guests: 2, venue: "espace",
      lines: [], discountCents: 0, totalCents: 0, choices: {}, insurance: { status: "attendue" }, caution: { cents: 0, status: "attendue", keptCents: 0 },
    });
    if (a.way) await say(ctx, r, a.body ?? "", a.way, `Votre visite du ${longDay(a.date)}`);
    await ctx.db.patch(r._id, { status: moveTo(r, "visite") });
    await log(ctx, { kind: "demande", text: `Visite ${a.way ? "proposée à" : "prévue avec"} ${r.name}, ${longDay(a.date, false)}`, by: "equipe", userId: ctx.user._id, requestId: r._id, eventId, clientId: r.clientId });
    return eventId;
  },
});

export const setVisit = mutation({
  args: { eventId: v.id("events"), status: v.union(v.literal("confirme"), v.literal("annule")) },
  handler: async (ctx, { eventId, status }): Promise<null> => {
    const e = await must(ctx, eventId, "Cette visite");
    if (e.kind !== "visite") throw fail("Cet événement n'est pas une visite.");
    await ctx.db.patch(eventId, status === "annule" ? { status, cancelledAt: Date.now() } : { status, cancelledAt: undefined });
    const r = e.requestId ? await ctx.db.get(e.requestId) : null;
    if (r?.status === "visite" && status === "annule") await ctx.db.patch(r._id, { status: await stateOf(ctx, r) });
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ classement

/** L'état que la demande mérite d'après son histoire : sert à la rouvrir. */
async function stateOf(ctx: MutationCtx, r: Doc<"requests">): Promise<Doc<"requests">["status"]> {
  const quote = await quoteOf(ctx, r);
  if (quote?.status === "signe") return "gagne";
  if (quote?.status === "envoye") return "devis";
  if ((await visitsOf(ctx, r._id)).length) return "visite";
  const last = (await ctx.db.query("requestMessages").withIndex("by_request", (q) => q.eq("requestId", r._id)).order("desc").collect()).find((m) => m.channel !== "note");
  return last?.from === "agence" ? "repondu" : "nouveau";
}

export const close = mutation({
  args: { id: v.id("requests"), reason: v.string() },
  handler: async (ctx, { id, reason }): Promise<null> => {
    const r = await must(ctx, id, "Cette demande");
    if (r.status === "gagne") throw fail("Cette demande a donné lieu à un devis signé. Annulez plutôt l'événement depuis son dossier.");
    const closedReason = clean(reason, 300);
    if (!closedReason) throw fail("Indiquez pourquoi la demande s'arrête.");
    await ctx.db.patch(id, { status: "perdu", closedReason });
    await log(ctx, { kind: "demande", text: `Demande de ${r.name} classée sans suite : ${closedReason}`, by: "equipe", userId: ctx.user._id, requestId: id, clientId: r.clientId });
    return null;
  },
});

export const archive = mutation({
  args: { id: v.id("requests") },
  handler: async (ctx, { id }): Promise<null> => {
    await must(ctx, id, "Cette demande");
    await ctx.db.patch(id, { archivedAt: Date.now() });
    return null;
  },
});

export const reopen = mutation({
  args: { id: v.id("requests") },
  handler: async (ctx, { id }): Promise<null> => {
    const r = await must(ctx, id, "Cette demande");
    await ctx.db.patch(id, { archivedAt: undefined, closedReason: undefined, status: r.status === "perdu" ? await stateOf(ctx, r) : r.status });
    return null;
  },
});

export const toClient = mutation({
  args: { id: v.id("requests") },
  handler: (ctx, { id }): Promise<Id<"clients">> => clientForRequest(ctx, id),
});
