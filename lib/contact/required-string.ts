import { z } from "zod";

/**
 * Chaîne obligatoire des formulaires de contact.
 *
 * Un `<select>` laissé sur son option désactivée, ou un champ absent de la requête,
 * arrive `undefined`. Le « requis » d'un `.min(1)` ne s'applique qu'aux chaînes : Zod
 * renvoyait alors son message par défaut en anglais (« Invalid input: expected string,
 * received undefined »). `error` donne le même message « requis » dans les deux cas.
 */
export const requiredString = (message: string) =>
  z.string({ error: message }).trim().min(1, message);
