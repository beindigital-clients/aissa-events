/** Jours au format « AAAA-MM-JJ », sans heure ni fuseau. « Aujourd'hui » est celui de Paris. */

export type Day = string;
const DAY_MS = 86_400_000;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const SHORT = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const WEEK = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export const isDay = (s: string | undefined | null): s is Day => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isTime = (s: string | undefined | null): s is string => !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const utc = (day: Day): Date => new Date(`${day}T12:00:00Z`);

/** Le jour de Paris à cet instant. */
export const dayInParis = (at: number): Day => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
/** L'heure de Paris à cet instant, pour un calcul : « 14:05 ». */
export const clockInParis = (at: number): string => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
/** La même, à lire : « 14 h 05 ». */
export const timeInParis = (at: number): string => {
  const [h, m] = clockInParis(at).split(":");
  return `${Number(h)} h ${m}`;
};
export const today = (): Day => dayInParis(Date.now());

export const addDays = (day: Day, n: number): Day => new Date(utc(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);
/** Nombre de jours de `from` à `to` : positif si `to` est après. */
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to).getTime() - utc(from).getTime()) / DAY_MS);
export const weekday = (day: Day): number => utc(day).getUTCDay();
export const yearOf = (day: Day): number => Number(day.slice(0, 4));
export const monthOf = (day: Day): string => day.slice(0, 7);
export const addMonths = (month: string, n: number): string => {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};
export const daysInMonth = (month: string): number => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

const first = (n: number): string => (n === 1 ? "1er" : String(n));
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** « 12 juin », avec l'année si elle diffère de `ref`. */
export const shortDay = (day: Day, ref: Day = today()): string => {
  const d = utc(day);
  const base = `${first(d.getUTCDate())} ${SHORT[d.getUTCMonth()]}`;
  return yearOf(day) === yearOf(ref) ? base : `${base} ${d.getUTCFullYear()}`;
};
/** « samedi 12 juin 2027 ». */
export const longDay = (day: Day, year = true): string => {
  const d = utc(day);
  return `${WEEK[d.getUTCDay()]} ${first(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ""}`;
};
/** « juin 2027 ». */
export const monthName = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const shortMonth = (month: string): string => capital(SHORT[Number(month.slice(5, 7)) - 1]);
/** « 14:30 » donne « 14 h 30 ». */
export const frenchTime = (t: string): string => `${Number(t.slice(0, 2))} h ${t.slice(3)}`;

/** « Aujourd'hui », « Demain », « Hier », « dans 5 jours », « il y a 3 jours ». */
export function relativeDay(day: Day, ref: Day = today()): string {
  const n = daysBetween(ref, day);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  return n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`;
}
/** « Aujourd'hui, 14 h 05 », « Hier, 9 h 12 », « 12 juin, 9 h 12 ». */
export function momentLabel(at: number, ref: Day = today()): string {
  const day = dayInParis(at);
  const n = daysBetween(ref, day);
  const d = n === 0 ? "Aujourd'hui" : n === -1 ? "Hier" : capital(shortDay(day, ref));
  return `${d}, ${timeInParis(at)}`;
}
