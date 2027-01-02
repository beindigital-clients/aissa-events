"use client";

import { useCallback } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * L'état de l'écran vit dans l'adresse : vue, mois, onglet, fiche ouverte. `push` ajoute une étape au bouton Retour, `replace` non
 * (fermeture d'un panneau). Passer par `history` évite de redemander la page au serveur.
 */
export function useAddress() {
  const params = useSearchParams();
  const path = usePathname();
  const go = useCallback(
    (way: "pushState" | "replaceState", patch: Record<string, string | null>) => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const query = next.toString();
      window.history[way](null, "", query ? `${path}?${query}` : path);
    },
    [path],
  );
  return {
    get: (key: string): string | null => params.get(key),
    push: useCallback((patch: Record<string, string | null>) => go("pushState", patch), [go]),
    replace: useCallback((patch: Record<string, string | null>) => go("replaceState", patch), [go]),
  };
}
