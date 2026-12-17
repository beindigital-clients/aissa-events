import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * Préférence « moins de mouvement », sûre pour l'hydratation.
 *
 * `useReducedMotion()` de Motion vaut `null` côté serveur puis la vraie valeur dès le
 * premier rendu navigateur : un composant qui change son BALISAGE selon cette valeur
 * produit un HTML serveur différent du rendu client pour les visiteurs concernés, et
 * React lève l'erreur d'hydratation #418. Ce hook renvoie `false` côté serveur ET
 * pendant l'hydratation, puis la vraie valeur juste après : le balisage reste
 * identique, seul le comportement (effets, gestionnaires) change.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
