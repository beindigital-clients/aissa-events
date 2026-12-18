/**
 * Consentement aux services tiers chargés sur le site. Deux finalités, que le
 * visiteur autorise séparément :
 *  - `analytics` : mesure d'audience (PostHog) ;
 *  - `assistant` : assistant virtuel (chatbot Limova).
 *
 * Règles :
 *  - aucun choix enregistré = rien ne se charge ;
 *  - une finalité ne se charge qu'avec son propre accord ;
 *  - le choix expire après 6 mois : le visiteur est alors réinterrogé ;
 *  - un stockage indisponible ou une valeur corrompue vaut « aucun choix ».
 *
 * Le choix reste dans le navigateur (localStorage), il n'est envoyé à aucun serveur.
 */
export type ConsentChoices = {
  analytics: boolean;
  assistant: boolean;
};

/** « Tout refuser ». */
export const NO_CONSENT: ConsentChoices = { analytics: false, assistant: false };

export const CONSENT_KEY = "aissa-events:consent";
export const CONSENT_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

/** L'assistant virtuel est toujours présent sur le site : sa finalité est toujours proposée. */
export const ASSISTANT_ENABLED = true;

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
): ConsentChoices | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { analytics, assistant, at } = value as {
      analytics?: unknown;
      assistant?: unknown;
      at?: unknown;
    };
    if (typeof analytics !== "boolean" || typeof assistant !== "boolean") {
      return null;
    }
    if (typeof at !== "number" || !Number.isFinite(at)) return null;
    if (at > now) return null;
    if (now - at > CONSENT_MAX_AGE_MS) return null;
    return { analytics, assistant };
  } catch {
    return null;
  }
}

export function writeConsent(
  storage: Writer | null,
  choices: ConsentChoices,
  now: number = Date.now(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      CONSENT_KEY,
      JSON.stringify({
        analytics: choices.analytics,
        assistant: choices.assistant,
        at: now,
      }),
    );
  } catch {
    // Stockage plein ou bloqué : le choix vaudra « aucun choix » au prochain chargement.
  }
}

export function mayLoadAnalytics(choices: ConsentChoices | null): boolean {
  return choices?.analytics === true;
}

export function mayLoadAssistant(choices: ConsentChoices | null): boolean {
  return choices?.assistant === true;
}

/**
 * Pages où la mesure d'audience ne s'exerce jamais, même après accord :
 *  - `/studio` : l'outil des éditeurs du site, pas une page de visiteurs ;
 *  - `/catalogue` : un document à imprimer, sans bandeau ni lien « Gérer mes cookies ».
 * Un visiteur qui accepte ailleurs n'y est donc pas suivi, alors qu'il n'y a aucun moyen
 * d'y retirer son accord.
 */
const UNMEASURED_PREFIXES = ["/studio", "/catalogue"];

export function isMeasuredPath(pathname: string): boolean {
  return !UNMEASURED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
