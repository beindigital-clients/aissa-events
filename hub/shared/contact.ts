/** Coordonnées et réponses libres d'un formulaire : téléphone, e-mail, date écrite en français, nombre d'invités. */
import { addDays, isDay, type Day } from "./dates";

/** « 06 39 98 12 34 », « +33 (0)6 39 98 12 34 » et « 0033639981234 » désignent le même numéro : « 33639981234 ». Vide si trop court. */
export function phoneKey(phone: string | undefined | null): string {
  const text = (phone ?? "").replace(/\(0\)/g, "").trim();
  let digits = text.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!text.startsWith("+") && digits.startsWith("0")) digits = `33${digits.slice(1)}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}
/** Un numéro français se lit « 06 39 98 12 34 », quelle que soit la façon dont il est arrivé. Les autres restent tels quels. */
export function prettyPhone(phone: string): string {
  const fr = /^33(\d{9})$/.exec(phoneKey(phone));
  return fr ? `0${fr[1]}`.replace(/(\d{2})(?=\d)/g, "$1 ") : phone;
}
export const emailKey = (email: string | undefined | null): string => (email ?? "").trim().toLowerCase();
export const isEmail = (s: string): boolean => s.length <= 160 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(s);

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const whatsappHref = (phone: string, text?: string): string | null => {
  const key = phoneKey(phone);
  return key ? `https://wa.me/${key}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null;
};
export const mailHref = (email: string, subject?: string, body?: string): string => {
  const q = [subject ? `subject=${encodeURIComponent(subject)}` : "", body ? `body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}` : ""].filter(Boolean).join("&");
  return `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}${q ? `?${q}` : ""}`;
};

const MONTH = ["janv", "fevr", "mars", "avri", "mai", "juin", "juil", "aout", "sept", "octo", "nove", "dece"];
const monthIndex = (word: string): number => MONTH.findIndex((m) => word.startsWith(m) || (word.length >= 3 && m.startsWith(word)));

/**
 * Le jour exact écrit par le client : « 12 juin 2027 », « samedi 12 juin », « 12/06/2027 ». Sans année, le prochain 12 juin.
 * « Juin 2027 » ou « entre le 12 et le 20 juin » ne donnent pas de jour : mieux vaut demander que deviner.
 */
export function parseFrenchDay(text: string | undefined, today: Day): Day | undefined {
  const t = (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (isDay(t)) return t >= today ? t : undefined;
  const pad = (n: number | string) => String(n).padStart(2, "0");
  const make = (d: string, month: number, year: string | undefined): Day | undefined => {
    if (month < 1 || month > 12) return undefined;
    const y = year ? (year.length === 2 ? `20${year}` : year) : today.slice(0, 4);
    const day = `${y}-${pad(month)}-${pad(d)}`;
    if (!isDay(day)) return undefined;
    if (day >= today) return day;
    const next = `${Number(y) + 1}${day.slice(4)}`;
    return !year && isDay(next) ? next : undefined;
  };
  const slash = /^(?:\D*\s)?(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?$/.exec(t);
  if (slash) return make(slash[1], Number(slash[2]), slash[3]);
  const words = /^(?:(?:le|au|vers le)\s+)?(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+)?(\d{1,2})(?:er)?\s+([a-z]{3,9})\.?(?:\s+(\d{4}))?$/.exec(t);
  return words ? make(words[1], monthIndex(words[2]) + 1, words[3]) : undefined;
}

/** « 40 », « environ 40 personnes », « 40 à 50 » (le plus grand). `undefined` si aucun nombre plausible. */
export function parseGuests(text: string | undefined): number | undefined {
  const all = ((text ?? "").replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, "$1").match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n <= 5000);
  return all.length ? Math.max(...all) : undefined;
}

/** Jours suivants, à partir de demain. */
export const nextDays = (today: Day, n: number): Day[] => Array.from({ length: n }, (_, i) => addDays(today, i + 1));
