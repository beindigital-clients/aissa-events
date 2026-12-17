/**
 * Textes de confirmation de repli des formulaires de contact de l'accueil.
 *
 * Sanity renvoie `null` tant que l'éditeur n'a pas rempli ces champs (les
 * `initialValue` du schéma ne s'appliquent qu'aux nouveaux documents). Sans
 * repli, un envoi réussi affichait une boîte vide. Valeurs identiques aux
 * `initialValue` de `sanity/schemas/objects/page-sections.ts`.
 */
export const DEFAULT_SUCCESS_TITLE = "Merci !";
export const DEFAULT_PARTICULIER_SUCCESS_MESSAGE =
  "Aïssa répond sous 48h ouvrées.";
export const DEFAULT_PRO_SUCCESS_MESSAGE =
  "Votre demande est transmise. Aïssa Events revient vers vous sous 48 h ouvrées.";
