/**
 * `FormData.get()` renvoie `null` quand un champ est absent de la requête
 * (select désactivé, champ non rendu par le formulaire). Zod distingue `null`
 * de `undefined` : sans cette normalisation, un champ facultatif absent est
 * refusé (« Invalid input ») alors qu'il ne devrait pas l'être.
 */
export function nullToUndefined(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value === null ? undefined : value]),
  );
}

/**
 * Valeurs saisies, par nom de champ (une liste : un champ à choix multiples comme
 * `services` peut en porter plusieurs).
 */
export type SubmittedValues = Record<string, string[]>;

/** Noms de champ qu'un visiteur pourrait envoyer pour fausser l'objet renvoyé. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Relit ce que le visiteur a saisi pour le lui renvoyer quand l'envoi échoue.
 *
 * Pourquoi : React 19 réinitialise le formulaire après chaque Server Action,
 * même en cas d'erreur. Sans valeurs renvoyées, le visiteur ressaisit tout
 * (message de 5000 caractères compris). Les formulaires les réaffichent via
 * `defaultValue`.
 *
 * Exclus : le champ piège `website` et les champs techniques `$ACTION_*` ajoutés
 * par Next. Les fichiers ne sont pas renvoyés (les formulaires n'en ont pas).
 */
export function readSubmittedValues(formData: FormData): SubmittedValues {
  const values: SubmittedValues = {};
  for (const key of new Set(formData.keys())) {
    if (key === "website" || key.startsWith("$ACTION") || UNSAFE_KEYS.has(key)) continue;
    const entries = formData.getAll(key).filter((v): v is string => typeof v === "string");
    if (entries.length > 0) values[key] = entries;
  }
  return values;
}

/**
 * Honeypot anti-bot : un navigateur envoie toujours le champ caché `website`
 * avec la valeur vide. Absent ou rempli, la requête ne vient pas du formulaire
 * (robot) : l'action simule un succès sans rien envoyer. À contrôler AVANT
 * `nullToUndefined`, qui ferait passer un champ absent pour un champ vide.
 */
export function isHoneypotTriggered(formData: FormData): boolean {
  return formData.get("website") !== "";
}
