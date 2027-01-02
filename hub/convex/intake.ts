/**
 * Arrivée des demandes : `POST /site/demande`, appelé par le serveur du site public. L'appel porte `Authorization: Bearer
 * <HUB_INTAKE_SECRET>`. Aucun navigateur n'y a accès : pas d'en-tête CORS. Les refus ne répètent jamais ce qui a été reçu.
 */
import { v } from "convex/values";
import { z } from "zod";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalMutation } from "./_generated/server";
import { emailKey, isEmail, parseFrenchDay, parseGuests, phoneKey, prettyPhone } from "../shared/contact";
import { clean, limit, log, optional, todayParis } from "./model/core";

const MAX_BYTES = 96 * 1024;
const MIN_SECRET = 32;
const PER_WINDOW = 200;
const WINDOW_MS = 10 * 60_000;

const text = (max: number) => z.string().trim().max(max);
const payload = z.object({
  externalId: z.string().regex(/^[\w:.=+/-]{8,200}$/),
  source: z.enum(["site", "entreprise", "whatsapp", "calendly"]),
  name: text(200).min(1),
  company: text(200).optional(),
  email: text(200).optional(),
  phone: text(60).optional(),
  eventType: text(200).optional(),
  /** Date et nombre d'invités tels que la personne les a écrits. */
  eventDate: text(200).optional(),
  guests: text(200).optional(),
  message: text(10_000).min(1),
  details: z.array(z.object({ label: text(80).min(1), value: text(3000).min(1) })).max(30).optional(),
  /** Messagerie : les messages d'une même conversation rejoignent la même demande. */
  conversation: text(120).optional(),
  /** Réponse déjà envoyée par l'assistant automatique. */
  reply: text(6000).optional(),
});

/** Comparaison en temps constant : les deux empreintes ont toujours la même longueur. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const answer = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const receive = httpAction(async (ctx, req) => {
  const secret = process.env.HUB_INTAKE_SECRET ?? "";
  if (secret.length < MIN_SECRET) return answer(503, { error: "non configuré" });
  if (!(await sameSecret(req.headers.get("authorization") ?? "", `Bearer ${secret}`))) return answer(401, { error: "refusé" });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return answer(413, { error: "trop long" });
  const raw = await req.arrayBuffer();
  if (raw.byteLength > MAX_BYTES) return answer(413, { error: "trop long" });
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return answer(400, { error: "illisible" });
  }
  const parsed = payload.safeParse(json);
  if (!parsed.success) return answer(400, { error: "champs invalides", champs: [...new Set(parsed.error.issues.map((i) => i.path.join(".")))].slice(0, 20) });
  const r: { ok: boolean; created: boolean } = await ctx.runMutation(internal.intake.store_, parsed.data);
  return r.ok ? answer(r.created ? 201 : 200, { ok: true }) : answer(429, { error: "trop d'appels" });
});

export const store_ = internalMutation({
  args: {
    externalId: v.string(), source: v.union(v.literal("site"), v.literal("entreprise"), v.literal("whatsapp"), v.literal("calendly")), name: v.string(), company: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()),
    eventType: v.optional(v.string()), eventDate: v.optional(v.string()), guests: v.optional(v.string()), message: v.string(), details: v.optional(v.array(v.object({ label: v.string(), value: v.string() }))), conversation: v.optional(v.string()), reply: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<{ ok: boolean; created: boolean }> => {
    if (await ctx.db.query("requestMessages").withIndex("by_external", (q) => q.eq("externalId", a.externalId)).first()) return { ok: true, created: false };
    try {
      await limit(ctx, "site:demande", PER_WINDOW, WINDOW_MS);
    } catch {
      return { ok: false, created: false };
    }
    const now = Date.now();
    const today = todayParis();
    const email = emailKey(a.email);
    const phone = clean(a.phone, 40);
    const details = (a.details ?? []).map((d) => ({ label: clean(d.label, 80), value: clean(d.value, 3000) })).filter((d) => d.label && d.value);
    const eventDate = parseFrenchDay(a.eventDate, today);
    const guests = parseGuests(a.guests);
    // ce que la personne a écrit reste lisible dès que la lecture automatique en perd une partie
    if (a.eventDate?.trim()) details.unshift({ label: "Date indiquée", value: clean(a.eventDate, 200) });
    if (a.guests?.trim() && String(guests ?? "") !== a.guests.trim()) details.unshift({ label: "Nombre de personnes indiqué", value: clean(a.guests, 200) });
    if (email && !isEmail(email)) details.push({ label: "Adresse e-mail indiquée", value: clean(a.email, 200) });
    if (phone && !phoneKey(phone)) details.push({ label: "Téléphone indiqué", value: phone });

    const key = a.conversation ? `conversation:${clean(a.conversation, 120)}` : a.externalId;
    const thread = a.conversation ? (await ctx.db.query("requests").withIndex("by_external", (q) => q.eq("externalId", key)).collect()).find((r) => !r.archivedAt && r.status !== "perdu" && r.status !== "gagne") : undefined;
    let requestId: Id<"requests">;
    if (thread) {
      requestId = thread._id;
      await ctx.db.patch(requestId, { lastMessageAt: now, status: thread.status === "repondu" ? "nouveau" : thread.status });
    } else {
      const name = (/^\+?\d{8,}$/.test(a.name.trim()) ? prettyPhone(a.name) : clean(a.name, 120)) || "Sans nom";
      requestId = await ctx.db.insert("requests", {
        status: "nouveau", source: a.source, name, company: optional(a.company, 120), email: email && isEmail(email) ? email : undefined, phone: phoneKey(phone) ? prettyPhone(phone) : undefined,
        eventType: clean(a.eventType, 120) || "Événement", eventDate, guests, details, externalId: key, receivedAt: now, lastMessageAt: now,
      });
      await log(ctx, { kind: "demande", text: `Nouvelle demande de ${name}`, by: "client", requestId });
    }
    const channel = a.source === "whatsapp" ? "whatsapp" : "site";
    await ctx.db.insert("requestMessages", { requestId, from: "client", channel, body: clean(a.message, 10_000), at: now, externalId: a.externalId });
    const reply = clean(a.reply, 6000);
    if (reply) await ctx.db.insert("requestMessages", { requestId, from: "agence", channel, body: reply, at: now + 1 });
    return { ok: true, created: true };
  },
});
