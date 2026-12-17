/**
 * Consentement à la mesure d'audience (PostHog).
 *
 * Règles :
 *  - aucun choix enregistré = aucune mesure ;
 *  - seul « accepted » autorise PostHog ;
 *  - le choix expire après 6 mois : le visiteur est alors réinterrogé ;
 *  - un stockage indisponible ou une valeur corrompue vaut « aucun choix ».
 *
 * Le choix reste dans le navigateur (localStorage), il n'est envoyé à aucun serveur.
 */
export type ConsentChoice = "accepted" | "refused";

export const CONSENT_KEY = "aissa-events:consent:analytics";
export const CONSENT_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

type Reader = Pick<Storage, "getItem">;
type Writer = Pick<Storage, "setItem">;

/** `localStorage`, ou `null` côté serveur ou si le navigateur le bloque. */
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readConsent(
  storage: Reader | null,
  now: number = Date.now(),
): ConsentChoice | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { choice, at } = value as { choice?: unknown; at?: unknown };
    if (choice !== "accepted" && choice !== "refused") return null;
    if (typeof at !== "number" || !Number.isFinite(at)) return null;
    if (at > now) return null;
    if (now - at > CONSENT_MAX_AGE_MS) return null;
    return choice;
  } catch {
    return null;
  }
}

export function writeConsent(
  storage: Writer | null,
  choice: ConsentChoice,
  now: number = Date.now(),
): void {
  if (!storage) return;
  try {
    storage.setItem(CONSENT_KEY, JSON.stringify({ choice, at: now }));
  } catch {
    // Stockage plein ou bloqué : le choix vaudra « aucun choix » au prochain chargement.
  }
}

export function mayLoadAnalytics(choice: ConsentChoice | null): boolean {
  return choice === "accepted";
}
