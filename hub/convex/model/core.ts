/** Opérations communes : numéros, journal, dates libres, catalogue en mémoire. */
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { CatalogLike } from "../../shared/catalog";
import { addDays, dayInParis, daysBetween, isDay, longDay, type Day } from "../../shared/dates";
import { fail } from "../lib/functions";

export const todayParis = (): Day => dayInParis(Date.now());

const PREFIX = { devis: "D", facture: "F", commande: "C", modification: "M" } as const;

/** Numéro suivant, sans trou dans l'année : « F-2027-004 ». */
export async function nextNumber(ctx: MutationCtx, kind: keyof typeof PREFIX): Promise<string> {
  const year = Number(todayParis().slice(0, 4));
  const row = await ctx.db.query("counters").withIndex("by_kind_year", (q) => q.eq("kind", kind).eq("year", year)).unique();
  const value = (row?.value ?? 0) + 1;
  if (row) await ctx.db.patch(row._id, { value });
  else await ctx.db.insert("counters", { kind, year, value });
  return `${PREFIX[kind]}-${year}-${String(value).padStart(3, "0")}`;
}

export async function log(ctx: MutationCtx, entry: Omit<Doc<"activity">, "_id" | "_creationTime" | "at">): Promise<void> {
  await ctx.db.insert("activity", { ...entry, at: Date.now() });
}

/** La fiche, ou une erreur lisible si elle n'existe plus. */
export async function must<T extends TableNames>(ctx: QueryCtx | MutationCtx, id: Id<T>, what = "Cette fiche"): Promise<Doc<T>> {
  const doc = await ctx.db.get(id);
  if (!doc) throw fail(`${what} n'existe plus.`);
  return doc as Doc<T>;
}

/** Tout le catalogue, archives comprises : un ancien devis doit toujours se décomposer. */
export async function catalogMap(ctx: QueryCtx | MutationCtx): Promise<Map<string, Doc<"catalogItems"> & CatalogLike>> {
  return new Map((await ctx.db.query("catalogItems").collect()).map((i) => [i._id as string, i as Doc<"catalogItems"> & CatalogLike]));
}

const minutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/**
 * Deux plages se chevauchent-elles ? Une fin avant le début passe minuit. Sans horaires, la journée entière est prise. `gap` : nombre de
 * jours de `a` à `b` ; la veille ou le lendemain ne gênent que si les horaires le montrent.
 */
export function overlaps(a: { startTime?: string; endTime?: string }, b: { startTime?: string; endTime?: string }, gap = 0): boolean {
  if (!a.startTime || !a.endTime || !b.startTime || !b.endTime) return gap === 0;
  const span = (x: { startTime?: string; endTime?: string }): [number, number] => {
    const s = minutes(x.startTime!);
    const e = minutes(x.endTime!);
    return [s, e <= s ? e + 1440 : e];
  };
  const [s1, e1] = span(a);
  const [s2, e2] = span(b).map((m) => m + gap * 1440);
  return s1 < e2 && s2 < e1;
}

/** Ce qui occupe déjà l'Espace Events ce jour-là : un événement confirmé bloque, une option se signale. */
export async function occupancy(ctx: QueryCtx | MutationCtx, slot: { date: Day; venue: "espace" | "exterieur"; startTime?: string; endTime?: string; exceptEventId?: Id<"events"> }): Promise<{ confirmed: Doc<"events">[]; options: Doc<"events">[] }> {
  if (slot.venue !== "espace" || !isDay(slot.date)) return { confirmed: [], options: [] };
  const same = (await ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", addDays(slot.date, -1)).lte("date", addDays(slot.date, 1))).collect()).filter((e) => e._id !== slot.exceptEventId && e.kind !== "visite" && e.venue === "espace" && overlaps(slot, e, daysBetween(slot.date, e.date)));
  return { confirmed: same.filter((e) => e.status === "confirme" || e.status === "termine"), options: same.filter((e) => e.status === "option") };
}

export async function assertFree(ctx: QueryCtx | MutationCtx, slot: Parameters<typeof occupancy>[1]): Promise<void> {
  const { confirmed } = await occupancy(ctx, slot);
  if (confirmed.some((e) => e.kind === "blocage")) throw fail(`Vous avez bloqué le ${longDay(slot.date)} dans le calendrier. Débloquez cette date ou choisissez-en une autre.`);
  if (confirmed.length) throw fail(`L'Espace Events est déjà réservé le ${longDay(slot.date)}. Choisissez une autre date ou d'autres horaires.`);
}

/** Limite d'appels d'une page publique. Lève une erreur au-delà de `max` appels dans la fenêtre. */
export async function limit(ctx: MutationCtx, key: string, max: number, windowMs: number): Promise<void> {
  const now = Date.now();
  const row = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", key)).unique();
  const times = (row?.times ?? []).filter((t) => now - t < windowMs);
  if (times.length >= max) throw fail("Trop d'essais en peu de temps. Réessayez dans quelques minutes.");
  if (row) await ctx.db.patch(row._id, { times: [...times, now] });
  else await ctx.db.insert("rateLimits", { key, times: [now] });
}

/** Texte saisi par une personne : espaces réduits, longueur bornée, sans les caractères qui inversent le sens de lecture. */
export const clean = (s: string | undefined, max = 200): string => (s ?? "").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, max);
export const optional = (s: string | undefined, max = 200): string | undefined => clean(s, max) || undefined;
/** Un montant ou une quantité venus de l'écran : entier de centimes, borné. */
export function money(cents: number, what = "Ce montant", min = 0): number {
  if (!Number.isInteger(cents) || cents < min || cents > 100_000_000) throw fail(`${what} n'est pas valable.`);
  return cents;
}
