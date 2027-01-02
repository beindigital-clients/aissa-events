/** Le calendrier, le planning, les événements terminés ; les visites et les dates bloquées. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { addDays, daysBetween, daysInMonth, isDay, isTime, longDay, type Day } from "../shared/dates";
import { fail, mutation, query } from "./lib/functions";
import { assertFree, catalogMap, clean, log, must, occupancy, optional, overlaps, todayParis } from "./model/core";
import { actionsFor, bilanOf, loadDossier, nextActions } from "./model/dossier";

const isMonth = (m: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const clientNames = async (ctx: QueryCtx, events: readonly Doc<"events">[]): Promise<Map<string, string>> => {
  const ids = [...new Set(events.flatMap((e) => (e.clientId ? [e.clientId] : [])))];
  return new Map((await Promise.all(ids.map((id) => ctx.db.get(id)))).flatMap((c) => (c ? [[c._id as string, c.name] as const] : [])));
};

export type CalendarItem = Pick<Doc<"events">, "_id" | "kind" | "status" | "name" | "type" | "date" | "startTime" | "endTime" | "venue" | "guests"> & { client: string };

/** Un mois du calendrier. Un événement annulé n'occupe plus la date : il n'apparaît pas. */
export const month = query({
  args: { month: v.string() },
  handler: async (ctx, a): Promise<CalendarItem[]> => {
    if (!isMonth(a.month)) return [];
    const last = `${a.month}-${daysInMonth(a.month)}`;
    const rows = (await ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", `${a.month}-01`).lte("date", last)).collect()).filter((e) => e.status !== "annule");
    const names = await clientNames(ctx, rows);
    return rows
      .map((e) => ({ _id: e._id, kind: e.kind, status: e.status, name: e.name, type: e.type, date: e.date, startTime: e.startTime, endTime: e.endTime, venue: e.venue, guests: e.guests, client: names.get(e.clientId ?? "") ?? "" }))
      .sort((x, y) => x.date.localeCompare(y.date) || (x.startTime ?? "").localeCompare(y.startTime ?? ""));
  },
});

/** Les événements à venir, avec l'avancement de la préparation et la prochaine action. */
export const planning = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const rows = (await Promise.all((["option", "confirme"] as const).map((s) => ctx.db.query("events").withIndex("by_status", (q) => q.eq("status", s).gte("date", today)).collect()))).flat().filter((e) => e.kind === "evenement").sort((x, y) => x.date.localeCompare(y.date));
    return Promise.all(
      rows.map(async (e) => {
        const d = await loadDossier(ctx, e);
        const actions = nextActions(d, today);
        return {
          _id: e._id, name: e.name, date: e.date, status: e.status, guests: e.guests, venue: e.venue, totalCents: e.totalCents, client: d.client?.name ?? "",
          done: d.tasks.filter((t) => t.doneAt !== undefined).length, steps: d.tasks.length, startOn: d.tasks.reduce((a, t) => (t.dueOn < a ? t.dueOn : a), addDays(e.date, -60)),
          next: actions[0] ? { title: actions[0].title, detail: actions[0].detail, urgent: actions[0].rank <= 1 } : null, more: Math.max(0, actions.length - 1),
        };
      }),
    );
  },
});

/** Les événements terminés, avec leur marge pour l'administration seulement, puis les événements annulés. */
export const done = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const admin = ctx.user.role === "admin";
    const of = async (s: "termine" | "annule") => (await ctx.db.query("events").withIndex("by_status", (q) => q.eq("status", s)).order("desc").collect()).filter((e) => e.kind === "evenement");
    const [finished, cancelled, items] = await Promise.all([of("termine"), of("annule"), catalogMap(ctx)]);
    const names = await clientNames(ctx, [...finished, ...cancelled]);
    return {
      finished: await Promise.all(
        finished.map(async (e) => {
          const d = await loadDossier(ctx, e);
          const b = admin ? bilanOf(d, items) : null;
          const margin = b && { plannedCents: b.plannedMarginCents, realCents: b.realMarginCents, salesHtCents: b.salesHtCents, waiting: b.waiting };
          return { _id: e._id, name: e.name, date: e.date, client: names.get(e.clientId ?? "") ?? "", margin, reviewed: !!e.review, left: actionsFor(ctx.user, d, today).length };
        }),
      ),
      cancelled: cancelled.map((e) => ({ _id: e._id, name: e.name, date: e.date, client: names.get(e.clientId ?? "") ?? "", totalCents: e.totalCents, reason: e.cancelReason ?? "" })),
    };
  },
});

/** Une visite ou une date bloquée, pour son panneau. */
export const entry = query({
  args: { id: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("events", a.id);
    const event = id ? await ctx.db.get(id) : null;
    if (!event) return null;
    const request = event.requestId ? await ctx.db.get(event.requestId) : null;
    const client = event.clientId ? await ctx.db.get(event.clientId) : null;
    const run = event.kind === "blocage" ? await blockRun(ctx, event) : [];
    return { event, run: run.map((e) => e.date), contact: request ? { name: request.name, phone: request.phone, email: request.email } : client ? { name: client.name, phone: client.phone, email: client.email } : null, requestId: request && !request.archivedAt ? request._id : null };
  },
});

/** Ce qui occupe un créneau : sert à prévenir avant d'enregistrer. */
export const slot = query({
  args: { date: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), except: v.optional(v.id("events")) },
  handler: async (ctx, a) => {
    if (!isDay(a.date)) return { booked: [], options: [], visits: [] };
    const at = { date: a.date, venue: "espace" as const, startTime: a.startTime, endTime: a.endTime, exceptEventId: a.except };
    const { confirmed, options } = await occupancy(ctx, at);
    const visits = (await ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", a.date)).collect()).filter((e) => e.kind === "visite" && e.status !== "annule" && e._id !== a.except && overlaps(at, e));
    const name = (e: Doc<"events">) => e.name;
    return { booked: confirmed.map(name), options: options.map(name), visits: visits.map(name) };
  },
});

// ------------------------------------------------------------------------------------------------ visites

const blank = { guests: 0, lines: [], discountCents: 0, totalCents: 0, choices: {}, insurance: { status: "attendue" as const }, caution: { cents: 0, status: "attendue" as const, keptCents: 0 } };

/** Crée, modifie ou déplace une visite. */
export const saveVisit = mutation({
  args: { id: v.optional(v.id("events")), name: v.string(), date: v.string(), startTime: v.string(), endTime: v.string(), guests: v.optional(v.number()), notes: v.optional(v.string()), requestId: v.optional(v.id("requests")) },
  handler: async (ctx, a): Promise<Id<"events">> => {
    const name = clean(a.name, 120);
    if (!name) throw fail("Indiquez le nom de la personne qui visite.");
    if (!isDay(a.date)) throw fail("Choisissez le jour de la visite.");
    if (!isTime(a.startTime) || !isTime(a.endTime)) throw fail("Indiquez l'heure de début et l'heure de fin.");
    if (a.endTime <= a.startTime) throw fail("L'heure de fin doit être après l'heure de début.");
    if (a.guests !== undefined && (!Number.isInteger(a.guests) || a.guests < 0 || a.guests > 500)) throw fail("Le nombre de personnes n'est pas valable.");
    const old = a.id ? await must(ctx, a.id, "Cette visite") : null;
    if (old && old.kind !== "visite") throw fail("Cette fiche n'est pas une visite.");
    if (old?.status === "annule") throw fail("Cette visite est annulée. Rétablissez-la d'abord.");
    const today = todayParis();
    if (a.date < today && a.date !== old?.date) throw fail("Ce jour est déjà passé. Choisissez une autre date.");
    const doc = { name: /^visite/i.test(name) ? name : `Visite, ${name}`, date: a.date, startTime: a.startTime, endTime: a.endTime, guests: a.guests ?? 0, notes: optional(a.notes, 2000) };
    const when = `${longDay(a.date)} de ${a.startTime.replace(":", " h ")} à ${a.endTime.replace(":", " h ")}`;
    const by = { by: "equipe" as const, userId: ctx.user._id };
    if (old) {
      const moved = old.date !== a.date || old.startTime !== a.startTime || old.endTime !== a.endTime;
      await ctx.db.patch(old._id, { ...doc, ...(moved && old.status === "termine" && a.date >= today ? { status: "confirme" as const } : {}) });
      if (moved) await log(ctx, { kind: "visite", text: `${doc.name} déplacée au ${when}`, ...by, eventId: old._id, requestId: old.requestId, clientId: old.clientId });
      return old._id;
    }
    const request = a.requestId ? await must(ctx, a.requestId, "Cette demande") : null;
    const id = await ctx.db.insert("events", { ...blank, ...doc, kind: "visite", status: "confirme", type: "Visite", venue: "espace", requestId: request?._id, clientId: request?.clientId });
    if (request && (request.status === "nouveau" || request.status === "repondu")) await ctx.db.patch(request._id, { status: "visite" });
    await log(ctx, { kind: "visite", text: `${doc.name} prévue le ${when}`, ...by, eventId: id, requestId: request?._id, clientId: request?.clientId });
    return id;
  },
});

// ------------------------------------------------------------------------------------------------ dates bloquées

const MAX_BLOCK = 62;
/** Les jours bloqués voisins, du même motif : une période de congés se débloque d'un coup. */
async function blockRun(ctx: QueryCtx, e: Doc<"events">): Promise<Doc<"events">[]> {
  const rows = (await ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", addDays(e.date, -MAX_BLOCK)).lte("date", addDays(e.date, MAX_BLOCK))).collect()).filter((x) => x.kind === "blocage" && x.name === e.name);
  const byDay = new Map(rows.map((x) => [x.date, x]));
  let from: Day = e.date;
  while (byDay.has(addDays(from, -1))) from = addDays(from, -1);
  const out: Doc<"events">[] = [];
  for (let d = from; byDay.has(d); d = addDays(d, 1)) out.push(byDay.get(d)!);
  return out;
}

export const block = mutation({
  args: { from: v.string(), to: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, a): Promise<number> => {
    if (!isDay(a.from) || !isDay(a.to)) throw fail("Choisissez le jour à bloquer.");
    if (a.to < a.from) throw fail("Le dernier jour doit être après le premier.");
    if (a.from < todayParis()) throw fail("Ce jour est déjà passé. Choisissez une autre date.");
    const n = daysBetween(a.from, a.to) + 1;
    if (n > MAX_BLOCK) throw fail("Bloquez deux mois au plus à la fois.");
    const name = clean(a.reason, 80) || "Date bloquée";
    for (let i = 0; i < n; i++) {
      const date = addDays(a.from, i);
      await assertFree(ctx, { date, venue: "espace" });
      await ctx.db.insert("events", { ...blank, kind: "blocage", status: "confirme", name, type: "Date bloquée", date, venue: "espace" });
    }
    return n;
  },
});

export const unblock = mutation({
  args: { id: v.id("events"), all: v.boolean() },
  handler: async (ctx, { id, all }): Promise<number> => {
    const e = await must(ctx, id, "Ce blocage");
    if (e.kind !== "blocage") throw fail("Cette date n'est pas bloquée.");
    const rows = all ? await blockRun(ctx, e) : [e];
    for (const r of rows) await ctx.db.delete(r._id);
    return rows.length;
  },
});
