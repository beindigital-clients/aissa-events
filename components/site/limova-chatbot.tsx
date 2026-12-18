"use client";

import { useEffect, useState } from "react";
import { loadAssistant, removeAssistant } from "@/lib/assistant";
import { mayLoadAssistant } from "@/lib/consent";
import { useConsent } from "@/lib/consent-store";

/** Premier geste du visiteur : défilement, molette, toucher, clic ou touche. */
const FIRST_GESTURE_EVENTS = [
  "scroll",
  "wheel",
  "touchstart",
  "pointerdown",
  "keydown",
] as const;

/**
 * Widget Limova (chatbot). Il se charge seulement si deux conditions sont réunies :
 * le visiteur a accepté la finalité « assistant virtuel » (bandeau de consentement)
 * et il a fait un premier geste sur la page.
 *
 * Pourquoi le consentement : le widget charge une iframe hébergée chez Render, qui
 * embarque son propre PostHog (identifiant enregistré dans le stockage de l'iframe)
 * et un suivi d'erreurs. Tout cela part dès le chargement du script, sans geste du
 * visiteur. Sans accord, ni le script ni l'iframe ne se chargent.
 *
 * Pourquoi le premier geste : le script pèse environ 2 Mo (PERF-001). Le charger au
 * `onload` faisait passer le LCP mobile de 1,1 s à 16 s. Le script externe injecte
 * ensuite son propre bouton flottant dans le DOM. Le domaine
 * `limova-web-sltj.onrender.com` est autorisé dans la CSP (`script-src` +
 * `connect-src`), cf. `next.config.ts`.
 *
 * Le script est ajouté à la main (`lib/assistant.ts`) plutôt que par `next/script` :
 * quand le visiteur retire son accord, on enlève le script et l'iframe sans
 * recharger la page, et un nouvel accord doit pouvoir les remettre. `next/script`
 * ne réexécute pas un script déjà chargé.
 */
export function LimovaChatbot() {
  const { ready, choices } = useConsent();
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const arm = () => setArmed(true);
    for (const type of FIRST_GESTURE_EVENTS) {
      window.addEventListener(type, arm, { once: true, passive: true });
    }
    return () => {
      for (const type of FIRST_GESTURE_EVENTS) {
        window.removeEventListener(type, arm);
      }
    };
  }, []);

  const allowed = ready && mayLoadAssistant(choices);

  useEffect(() => {
    if (!armed || !allowed) return;
    loadAssistant();
    return removeAssistant;
  }, [armed, allowed]);

  return null;
}
