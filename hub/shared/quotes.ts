/** Contrôles d'un devis ou d'une modification. L'écran les affiche, `convex/quotes.ts` refuse l'envoi quand l'un d'eux bloque. */
import { diffLines, explode, linesTotal, type CatalogLike, type LineLike } from "./catalog";
import { capital, frenchTime, isDay, longDay, type Day } from "./dates";
import { formatCents, formatQty } from "./money";

export interface Check {
  key: string;
  level: "ok" | "attention" | "bloque";
  title: string;
  detail?: string;
}
export interface CheckInput {
  client: { name: string; email?: string } | null;
  eventName: string;
  eventDate: string;
  startTime?: string;
  endTime?: string;
  guests: number;
  venue: "espace" | "exterieur";
  venueAddress?: string;
  lines: readonly LineLike[];
  discountCents: number;
  /** Absent pour une modification : elle n'expire pas. */
  validUntil?: string;
}
export interface CheckContext {
  today: Day;
  capacity: number;
  /** Noms de ce qui occupe l'Espace Events ce jour-là. `undefined` : pas encore connu. */
  busy?: { confirmed: string[]; options: string[] };
  /** Matériel manquant ce jour-là, tous événements confondus. */
  shortages?: readonly { name: string; needed: number; available: number }[];
  items: ReadonlyMap<string, CatalogLike>;
}

/** Une prestation déjà comprise dans une formule du même devis : souvent un oubli. */
export function duplicates(lines: readonly LineLike[], items: ReadonlyMap<string, CatalogLike>): { name: string; pack: string }[] {
  const out: { name: string; pack: string }[] = [];
  for (const l of lines) {
    const it = l.itemId ? items.get(l.itemId) : undefined;
    // du mobilier en plus d'une formule est courant ; un DJ en double ne l'est pas
    if (!it || it.source === "stock" || it.components?.length) continue;
    const pack = lines.find((o) => o !== l && o.itemId && o.itemId !== l.itemId && items.get(o.itemId)?.components?.length && explode([o], items).some((leaf) => leaf.itemId === l.itemId));
    if (pack && it.priceCents > 0 && !["personne", "pièce", "table", "heure"].includes((l as { unit?: string }).unit ?? "")) out.push({ name: l.name, pack: pack.name });
  }
  return out;
}

export function checkQuote(q: CheckInput, c: CheckContext): Check[] {
  const out: Check[] = [];
  const add = (key: string, level: Check["level"], title: string, detail?: string) => out.push({ key, level, title, detail });
  const total = linesTotal(q.lines);

  if (!q.client) add("client", "bloque", "Client à choisir");
  else if (!q.client.email) add("email", "attention", "Client sans adresse e-mail", "Vous pourrez copier le lien et l'envoyer vous-même.");
  if (!q.eventName.trim()) add("nom", "bloque", "Nom de l'événement à indiquer", "Par exemple : Anniversaire de Mariam.");

  const shared = c.busy?.confirmed.length ? "bloque" : c.busy?.options.length ? "attention" : "ok";
  if (!isDay(q.eventDate)) add("date", "bloque", "Date à préciser");
  else if (q.eventDate < c.today) add("date", "bloque", "Date déjà passée", capital(longDay(q.eventDate)));
  else if (q.venue === "espace") {
    if (shared === "bloque") add("date", "bloque", "Date déjà prise", `${c.busy!.confirmed.join(", ")}. Changez la date ou les horaires.`);
    else if (shared === "attention") add("date", "attention", "Date déjà en option", `${c.busy!.options.join(", ")}. Le premier qui signe réserve la date.`);
    else if (c.busy) add("date", "ok", "Date libre", capital(longDay(q.eventDate)));
  }
  if (!!q.startTime !== !!q.endTime) add("heures", "bloque", "Horaires incomplets", "Indiquez le début et la fin.");
  else if (q.startTime && q.startTime === q.endTime) add("heures", "bloque", "Horaires à corriger", "Le début et la fin sont identiques.");
  else if (!q.startTime) add("heures", "attention", "Horaires à préciser", q.venue === "espace" ? "Sans horaires, toute la journée est réservée." : undefined);

  if (!q.guests) add("invites", "attention", "Nombre d'invités à préciser");
  else if (q.venue === "espace" && q.guests > c.capacity) add("invites", "attention", "Trop d'invités", `L'Espace Events accueille ${c.capacity} personnes au maximum.`);
  else if (q.venue === "espace") add("invites", "ok", "Capacité respectée", `${q.guests} invités sur ${c.capacity}`);
  if (q.venue === "exterieur" && !q.venueAddress?.trim()) add("lieu", "attention", "Adresse du lieu à préciser");

  if (!q.lines.length) add("lignes", "bloque", "Aucune prestation", "Ajoutez au moins une prestation.");
  const unnamed = q.lines.filter((l) => !l.name.trim()).length;
  if (unnamed) add("noms", "bloque", unnamed > 1 ? `${unnamed} lignes sans nom` : "Une ligne sans nom", "Donnez-lui un nom ou retirez-la.");
  if (q.lines.some((l) => l.qty <= 0)) add("quantites", "bloque", "Une quantité est à zéro", "Corrigez-la ou retirez la ligne.");
  if (q.lines.length && q.discountCents > total) add("remise", "bloque", "Remise trop élevée", `Elle dépasse le montant des prestations, ${formatCents(total)}.`);
  else if (q.lines.length && total - q.discountCents === 0) add("remise", "attention", "Total à zéro", "Le client ne paiera rien.");
  for (const d of duplicates(q.lines, c.items)) add(`double:${d.name}`, "attention", `${d.name} en double`, `Déjà compris dans ${d.pack}.`);
  if (c.shortages && q.lines.length) {
    if (!c.shortages.length) add("materiel", "ok", "Matériel disponible", "Rien à louer en plus.");
    else add("materiel", "attention", "Matériel insuffisant", c.shortages.map((s) => `${s.name} : ${formatQty(s.needed)} demandés, ${formatQty(s.available)} disponibles`).join(". "));
  }
  if (q.validUntil !== undefined) {
    if (!isDay(q.validUntil)) add("validite", "bloque", "Date de validité à préciser");
    else if (q.validUntil < c.today) add("validite", "bloque", "Date de validité passée");
    else if (isDay(q.eventDate) && q.validUntil > q.eventDate) add("validite", "attention", "Validité après l'événement", "Choisissez une date plus proche.");
  }
  const rank = { bloque: 0, attention: 1, ok: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Le nombre d'invités change : les lignes « par personne » qui le suivaient changent avec lui. */
export const followGuests = <L extends { unit?: string; qty: number }>(lines: readonly L[], from: number, to: number): L[] => lines.map((l) => (from > 0 && to > 0 && l.unit === "personne" && l.qty === from ? { ...l, qty: to } : l));

/** Remplit les valeurs d'un article du contrat : délai du solde, caution, capacité, heure supplémentaire. */
export const fillClause = (body: string, v: { balanceDays: number; cautionCents: number; capacity: number; extraHourCents: number }): string =>
  body.replaceAll("{{solde_jours}}", String(v.balanceDays)).replaceAll("{{capacite}}", String(v.capacity)).replaceAll("{{heure_sup}}", formatCents(v.extraHourCents)).replaceAll("{{caution}}", formatCents(v.cautionCents));

export interface TermsLike {
  lines: readonly (LineLike & { key: string })[];
  discountCents: number;
  guests: number;
  date: string;
  startTime?: string;
  endTime?: string;
}
/** Ce qu'une modification change au dossier signé : les prestations, puis le reste. */
export const amendmentChanges = (a: { before: TermsLike; after: TermsLike }) => {
  const rows = diffLines(a.before.lines, a.after.lines, (c) => formatCents(c), formatQty);
  const other: { label: string; before: string; after: string }[] = [];
  if (a.before.guests !== a.after.guests) other.push({ label: "Nombre d'invités", before: String(a.before.guests), after: String(a.after.guests) });
  if (a.before.date !== a.after.date) other.push({ label: "Date", before: longDay(a.before.date), after: longDay(a.after.date) });
  const hours = (t: typeof a.before) => (t.startTime && t.endTime ? `${frenchTime(t.startTime)} à ${frenchTime(t.endTime)}` : "À préciser");
  if (a.after.startTime && a.after.endTime && hours(a.before) !== hours(a.after)) other.push({ label: "Horaires", before: hours(a.before), after: hours(a.after) });
  if (a.before.discountCents !== a.after.discountCents) other.push({ label: "Remise", before: formatCents(a.before.discountCents), after: formatCents(a.after.discountCents) });
  return { rows, other };
};
