"use client";

import { startAnalytics, stopAnalytics } from "@/lib/analytics";
import {
  CONSENT_KEY,
  browserStorage,
  readConsent,
  writeConsent,
  type ConsentChoice,
} from "@/lib/consent";

/**
 * Petit store externe, lu avec `useSyncExternalStore`, partagé entre le bandeau
 * et le bouton « Gérer mes cookies » du pied de page.
 *
 * Côté serveur et pendant l'hydratation, `ready` vaut false : le bandeau ne
 * s'affiche pas, donc le HTML serveur et le premier rendu navigateur sont identiques.
 */
export type ConsentState = {
  ready: boolean;
  choice: ConsentChoice | null;
  /** Le visiteur a rouvert le bandeau depuis le pied de page. */
  reopened: boolean;
};

export const SERVER_STATE: ConsentState = {
  ready: false,
  choice: null,
  reopened: false,
};

let state: ConsentState | null = null;
const listeners = new Set<() => void>();

function emit(next: ConsentState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function getSnapshot(): ConsentState {
  state ??= {
    ready: true,
    choice: readConsent(browserStorage()),
    reopened: false,
  };
  return state;
}

export function getServerSnapshot(): ConsentState {
  return SERVER_STATE;
}

/**
 * Un autre onglet a changé le choix : on relit le stockage et on aligne PostHog
 * (démarrage si accepté, arrêt si refusé ou effacé).
 */
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== CONSENT_KEY) return;
  const previous = state?.choice ?? null;
  const choice = readConsent(browserStorage());
  emit({ ready: true, choice, reopened: false });
  if (choice === "accepted") startAnalytics();
  else if (previous === "accepted") stopAnalytics();
}

export function subscribe(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function choose(choice: ConsentChoice): void {
  writeConsent(browserStorage(), choice);
  if (choice === "accepted") startAnalytics();
  else stopAnalytics();
  emit({ ready: true, choice, reopened: false });
}

export function reopenPreferences(): void {
  emit({ ...getSnapshot(), reopened: true });
}
