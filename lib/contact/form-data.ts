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
 * Honeypot anti-bot : un navigateur envoie toujours le champ caché `website`
 * avec la valeur vide. Absent ou rempli, la requête ne vient pas du formulaire
 * (robot) : l'action simule un succès sans rien envoyer. À contrôler AVANT
 * `nullToUndefined`, qui ferait passer un champ absent pour un champ vide.
 */
export function isHoneypotTriggered(formData: FormData): boolean {
  return formData.get("website") !== "";
}
