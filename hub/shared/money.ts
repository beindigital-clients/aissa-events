/** Montants en centimes entiers. Les prix saisis et affichés au client sont TTC. */

const NNBSP = "\u202f";
const NBSP = "\u00a0";

/** « 1 590 € », ou « 1 590,50 € » quand il y a des centimes. */
export function formatCents(cents: number, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  const abs = Math.abs(Math.round(cents));
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP);
  const rest = abs % 100;
  const body = rest !== 0 || opts.decimals ? `${euros},${String(rest).padStart(2, "0")}` : euros;
  const sign = cents < 0 && abs !== 0 ? `−${NNBSP}` : opts.sign && abs !== 0 ? `+${NNBSP}` : "";
  return `${sign}${body}${NBSP}€`;
}

/** Lit « 1 590,50 », « 1590.5 » ou « 1 590 € ». `null` si ce n'est pas un montant. */
export function parseEuros(text: string): number | null {
  const clean = text.replace(/[\s\u00a0\u202f€]/g, "").replace(",", ".").replace(/^−/, "-");
  if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** La valeur d'un champ de saisie : « 1590 » ou « 1590,50 ». */
export const centsToInput = (cents: number): string => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ","));

/** Lit une quantité : « 40 », « 1,5 ». `null` si ce n'est pas un nombre positif. */
export function parseQty(text: string): number | null {
  const clean = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  return Number(clean);
}

export const formatQty = (qty: number): string => String(Math.round(qty * 100) / 100).replace(".", ",");

export interface Vat {
  mode: "assujetti" | "franchise";
  /** Taux en points de base : 2000 = 20 %. */
  rateBp: number;
}

/** Montant hors taxes d'un montant TTC. En franchise de TVA, les deux sont égaux. */
export const toHt = (ttc: number, vat: Vat): number => (vat.mode === "franchise" ? ttc : Math.round((ttc * 10_000) / (10_000 + vat.rateBp)));
export const vatOf = (ttc: number, vat: Vat): number => ttc - toHt(ttc, vat);

/** Part d'un montant, en pourcentage entier. Le reste est donc `total - part`. */
export const share = (cents: number, pct: number): number => Math.round((cents * Math.min(100, Math.max(0, pct))) / 100);
/** Taux de marge affiché, en pourcentage entier. */
export const rate = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 100) : 0);
