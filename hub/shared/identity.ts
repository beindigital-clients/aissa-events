/** Contrôles des identifiants français : SIRET, TVA, IBAN, BIC, téléphone. Chaque fonction rend la phrase à afficher, ou `null` si tout va bien. */

const digits = (s: string): string => s.replace(/\D/g, "");
const bare = (s: string): string => s.replace(/[\s.\-\u00a0\u202f]/g, "").toUpperCase();

const luhn = (n: string): boolean => [...n].reverse().reduce((a, c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); return a + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;

export function siretProblem(raw: string): string | null {
  const s = bare(raw);
  if (!s) return null;
  if (!/^\d{14}$/.test(s)) return "Un SIRET compte 14 chiffres.";
  // La Poste suit sa propre règle : la somme des chiffres est un multiple de 5
  const ok = luhn(s) || (s.startsWith("356000000") && [...s].reduce((a, c) => a + Number(c), 0) % 5 === 0);
  return ok ? null : "Ce SIRET contient une erreur. Recopiez-le depuis votre extrait Kbis ou votre avis de situation.";
}
export const formatSiret = (raw: string): string => { const s = bare(raw); return /^\d{14}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)} ${s.slice(9)}` : raw.trim(); };

export function vatProblem(raw: string, siret: string): string | null {
  const s = bare(raw);
  if (!s) return null;
  if (!/^FR[0-9A-Z]{2}\d{9}$/.test(s)) return "Un numéro de TVA français s'écrit FR, deux caractères, puis les 9 premiers chiffres du SIRET.";
  const siren = s.slice(4);
  const own = digits(siret).slice(0, 9);
  if (own.length === 9 && own !== siren) return "Ce numéro de TVA ne correspond pas au SIRET.";
  if (/^\d{2}$/.test(s.slice(2, 4)) && Number(s.slice(2, 4)) !== (12 + 3 * (Number(siren) % 97)) % 97) return "Ce numéro de TVA contient une erreur.";
  return null;
}
export const formatVat = (raw: string): string => { const s = bare(raw); return /^FR[0-9A-Z]{2}\d{9}$/.test(s) ? `${s.slice(0, 4)} ${s.slice(4)}` : raw.trim(); };

export function ibanProblem(raw: string): string | null {
  const s = bare(raw);
  if (!s) return null;
  if (s.startsWith("FR") && s.length !== 27) return "Un IBAN français compte 27 caractères.";
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return "Cet IBAN n'est pas complet.";
  let rest = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) rest = Number(`${rest}${/\d/.test(c) ? c : c.charCodeAt(0) - 55}`) % 97;
  return rest === 1 ? null : "Cet IBAN contient une erreur. Recopiez-le depuis votre relevé d'identité bancaire.";
}
export const formatIban = (raw: string): string => bare(raw).replace(/(.{4})(?=.)/g, "$1 ");

export const bicProblem = (raw: string): string | null => { const s = bare(raw); return !s || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s) ? null : "Un BIC compte 8 ou 11 caractères."; };
export const phoneProblem = (raw: string): string | null => { const s = raw.replace(/[\s.\-()\u00a0\u202f]/g, ""); return !s || /^(0[1-9]\d{8}|\+\d{8,15})$/.test(s) ? null : "Ce numéro de téléphone n'est pas complet."; };
export const formatPhone = (raw: string): string => { const s = raw.replace(/[\s.\-()\u00a0\u202f]/g, ""); return /^0\d{9}$/.test(s) ? s.replace(/(\d{2})(?=\d)/g, "$1 ") : raw.trim(); };

export interface CompanyInput { companyName: string; address: string; postalCode: string; city: string; siret: string; vatNumber: string; legalForm: string; email: string; phone: string; website: string; iban: string; bic: string; ownerName: string }
/** Les erreurs de la fiche de l'entreprise, champ par champ. Un champ laissé tel qu'il était enregistré n'est pas recontrôlé. */
export function companyProblems(a: CompanyInput, before?: CompanyInput): Partial<Record<keyof CompanyInput, string>> {
  const out: Partial<Record<keyof CompanyInput, string>> = {};
  const check = (k: keyof CompanyInput, problem: string | null) => { if (problem && !(before && before[k] === a[k] && a[k].trim())) out[k] = problem; };
  check("companyName", a.companyName.trim() ? null : "Indiquez le nom de l'entreprise.");
  check("ownerName", a.ownerName.trim() ? null : "Indiquez votre prénom : il signe les messages.");
  check("email", /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a.email.trim()) ? null : "Cette adresse e-mail n'est pas valide.");
  check("phone", phoneProblem(a.phone));
  check("postalCode", !a.postalCode.trim() || /^\d{5}$/.test(a.postalCode.trim()) ? null : "Un code postal compte 5 chiffres.");
  check("website", !a.website.trim() || /^https?:\/\/[^\s.]+\.\S+$/.test(a.website.trim()) ? null : "L'adresse du site commence par https://");
  check("siret", siretProblem(a.siret));
  const vat = vatProblem(a.vatNumber, a.siret);
  if (before && before.siret !== a.siret && vat) out.vatNumber = vat;
  else check("vatNumber", vat);
  check("iban", ibanProblem(a.iban));
  check("bic", bicProblem(a.bic));
  return out;
}

/** « Chrome sur Mac » : de quoi reconnaître un appareil. */
export function deviceLabel(agent: string | undefined): string {
  const a = agent ?? "";
  const os = /iPhone/.test(a) ? "iPhone" : /iPad/.test(a) ? "iPad" : /Android/.test(a) ? "téléphone Android" : /Windows/.test(a) ? "Windows" : /Mac OS X|Macintosh/.test(a) ? "Mac" : /CrOS/.test(a) ? "Chromebook" : /Linux/.test(a) ? "Linux" : "";
  const app = /Electron\//.test(a) ? "Application Aïssa Events" : /Edg\//.test(a) ? "Edge" : /Firefox\/|FxiOS/.test(a) ? "Firefox" : /Chrome\/|CriOS/.test(a) ? "Chrome" : /Safari\//.test(a) ? "Safari" : "";
  return app && os ? `${app} sur ${os}` : app || (os ? os.charAt(0).toUpperCase() + os.slice(1) : "Appareil inconnu");
}

// ------------------------------------------------------------------------------------------------ contrat

/** Les valeurs que le contrat reprend des réglages ou du devis. */
export const CLAUSE_VARS = [
  { name: "solde_jours", label: "Délai du solde", hint: "nombre de jours avant l'événement" },
  { name: "caution", label: "Montant de la caution", hint: "celui du devis" },
  { name: "heure_sup", label: "Prix de l'heure supplémentaire", hint: "celui des réglages" },
  { name: "capacite", label: "Capacité de l'Espace Events", hint: "nombre de personnes" },
] as const;
export function clauseProblem(body: string): string | null {
  const known = new Set<string>(CLAUSE_VARS.map((v) => v.name));
  const rest = body.replace(/\{\{([a-z_]+)\}\}/g, (m, name: string) => (known.has(name) ? "" : m));
  return /[{}]/.test(rest) ? "Une valeur automatique est abîmée. Effacez ce qui reste entre accolades, puis remettez-la avec un bouton." : null;
}
