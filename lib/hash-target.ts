/**
 * Identifiant de l'élément visé par un fragment d'URL (`#contact` → `contact`).
 * Retourne null si le fragment est vide, mal encodé ou ne désigne pas un id utilisable.
 */
export function hashTargetId(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  try {
    const id = decodeURIComponent(raw);
    return id.length > 0 ? id : null;
  } catch {
    return null;
  }
}
