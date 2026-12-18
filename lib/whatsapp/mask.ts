/**
 * Masque un identifiant de contact (numéro WhatsApp, identifiant Instagram) avant de
 * l'écrire dans les journaux Vercel : seuls les deux derniers caractères restent
 * visibles, de quoi relier deux lignes de journal sans exposer le numéro.
 */
export function maskContactRef(ref: string | null | undefined): string {
  if (!ref) return "inconnu";
  if (ref.length <= 4) return "•".repeat(ref.length);
  return `${"•".repeat(Math.min(ref.length - 2, 6))}${ref.slice(-2)}`;
}
