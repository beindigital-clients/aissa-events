"use client";

import { useSyncExternalStore } from "react";
import { startAnalytics, stopAnalytics } from "@/lib/analytics";
import { removeAssistant } from "@/lib/assistant";
import {
  CONSENT_KEY,
  browserStorage,
  mayLoadAnalytics,
  mayLoadAssistant,
  readConsent,
  writeConsent,
  type ConsentChoices,
} from "@/lib/consent";

/**
 * Petit store externe, lu avec `useSyncExternalStore`, partagé entre le bandeau,
 * le bouton « Gérer mes cookies » du pied de page et le chargement de Limova.
 *
 * Côté serveur et pendant l'hydratation, `ready` vaut false : le bandeau ne
 * s'affiche pas et Limova ne se charge pas, donc le HTML serveur et le premier
 * rendu navigateur sont identiques.
 */
export type ConsentState = {
  ready: boolean;
  /** Le choix enregistré, ou `null` si le visiteur n'a rien choisi (ou si le choix a expiré). */
  choices: ConsentChoices | null;
  /** Le visiteur a rouvert le bandeau depuis le pied de page. */
  reopened: boolean;
};

export const SERVER_STATE: ConsentState = {
  ready: false,
  choices: null,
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
    choices: readConsent(browserStorage()),
    reopened: false,
  };
  return state;
}

export function getServerSnapshot(): ConsentState {
  return SERVER_STATE;
}

export function useConsent(): ConsentState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Aligne PostHog et Limova sur un nouveau choix.
 * - PostHog démarre ou s'arrête tout de suite.
 * - Limova se charge par son composant (qui lit le store). Si l'accord est
 *   retiré alors qu'il était chargé, on retire son script et son iframe sans
 *   recharger la page : un formulaire en cours de saisie reste intact.
 */
function applyChoices(
  previous: ConsentChoices | null,
  next: ConsentChoices | null,
) {
  if (mayLoadAnalytics(next)) startAnalytics();
  else stopAnalytics();

  if (mayLoadAssistant(previous) && !mayLoadAssistant(next)) {
    removeAssistant();
  }
}

/**
 * Un autre onglet a changé le choix : on relit le stockage et on aligne les
 * services tiers de cet onglet.
 */
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== CONSENT_KEY) return;
  const previous = state?.choices ?? null;
  const choices = readConsent(browserStorage());
  emit({ ready: true, choices, reopened: false });
  applyChoices(previous, choices);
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
      // Plus personne n'écoute : la prochaine lecture relira le stockage, pour ne
      // pas réutiliser un choix périmé (changé dans un autre onglet entre-temps).
      state = null;
    }
  };
}

export function choose(choices: ConsentChoices): void {
  const previous = getSnapshot().choices;
  writeConsent(browserStorage(), choices);
  emit({ ready: true, choices, reopened: false });
  applyChoices(previous, choices);
}

export function reopenPreferences(): void {
  emit({ ...getSnapshot(), reopened: true });
}

/** Referme le bandeau rouvert, sans changer le choix enregistré. */
export function closePreferences(): void {
  emit({ ...getSnapshot(), reopened: false });
}
