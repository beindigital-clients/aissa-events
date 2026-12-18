export const SINGLE_LINE_MESSAGE = "Caractères non autorisés (saut de ligne ou caractère de contrôle)";

// Caractères de contrôle (dont retours à la ligne, tabulation et NUL) et séparateurs de ligne Unicode.
const CONTROL_CHARACTERS = /[\p{Cc}\u2028\u2029]/u;

/**
 * Vrai si la valeur tient sur une ligne, sans caractère de contrôle. Réservé aux champs
 * courts (prénom, nom, type d'événement) repris dans l'objet de l'e-mail, où un saut de
 * ligne permettrait d'injecter un en-tête. Le texte est déjà nettoyé par `trim()`.
 */
export function isSingleLine(value: string): boolean {
  return !CONTROL_CHARACTERS.test(value);
}
