export const PHONE_INVALID_MESSAGE = "Numéro de téléphone invalide";

// Chiffres, espaces, points, tirets et parenthèses, avec un « + » seulement en tête.
// Deux tests simples plutôt qu'une seule expression : le coût reste linéaire même sur une
// très longue chaîne (la limite de 40 caractères du schéma ne coupe pas l'évaluation).
const PHONE_CHARACTERS = /^\+?[\d\s().-]+$/;
const HAS_DIGIT = /\d/;

/**
 * Vrai si le texte ressemble à un numéro de téléphone : uniquement des caractères de numéro
 * et au moins un chiffre. Le format exact (national ou international) n'est pas imposé.
 * Le texte est déjà nettoyé par `trim()`.
 */
export function isPhoneLike(value: string): boolean {
  return PHONE_CHARACTERS.test(value) && HAS_DIGIT.test(value);
}
