/**
 * Filtres d'URL pour les valeurs saisies dans Sanity (liens de réseaux sociaux,
 * identifiants de vidéo). Un éditeur du CMS ne doit pas pouvoir injecter un
 * `javascript:` ou `data:` dans un lien affiché à tous les visiteurs.
 */

/** Schémas autorisés pour une URL externe : http(s), mailto et tel. */
const SAFE_EXTERNAL_URL = /^(https?:|mailto:|tel:)/i;

/**
 * Renvoie l'URL nettoyée (espaces de bord retirés) si son schéma est autorisé, sinon `null`.
 * Les retours à la ligne et tabulations internes sont refusés : certains navigateurs
 * les ignorent dans le schéma (`java\nscript:`).
 */
export function sanitizeExternalUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (!url) return null;
  // Caractères de contrôle : le navigateur les retire avant de lire le schéma.
  if (/[\u0000-\u001f\u007f]/.test(url)) return null;
  return SAFE_EXTERNAL_URL.test(url) ? url : null;
}

/** Identifiant YouTube ou Vimeo : lettres, chiffres, tiret et souligné, 64 caractères au plus. */
const VIDEO_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Renvoie l'identifiant s'il ne contient que des caractères sûrs pour un chemin d'embed. */
export function safeVideoId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  return VIDEO_ID.test(value) ? value : null;
}
