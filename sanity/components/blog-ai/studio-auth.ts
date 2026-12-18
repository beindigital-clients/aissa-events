import { publicEnv } from "@/lib/env-public";

/**
 * Récupère le jeton de session Sanity de la personne connectée au Studio.
 * Le Studio le garde dans le stockage local du navigateur (même clé que Sanity).
 * Les routes IA le font valider par le serveur : aucun secret partagé.
 */
export function getStudioAuthHeader(): string {
  let token: string | undefined;
  try {
    const raw = window.localStorage.getItem(
      `__studio_auth_token_${publicEnv.NEXT_PUBLIC_SANITY_PROJECT_ID}`,
    );
    token = raw ? (JSON.parse(raw) as { token?: string }).token : undefined;
  } catch {
    token = undefined;
  }
  if (!token) {
    throw new Error(
      "Session Sanity introuvable. Reconnecte-toi au Studio puis réessaie.",
    );
  }
  return `Bearer ${token}`;
}
