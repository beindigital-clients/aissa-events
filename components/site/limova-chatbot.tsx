"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { mayLoadAssistant } from "@/lib/consent";
import { useConsent } from "@/lib/consent-store";

const LIMOVA_SRC =
  "https://limova-web-sltj.onrender.com/scripts/chatbot-loader.js";
const LIMOVA_CONNECTION_ID = "9b0b1115-18a7-48b4-a3fb-986a57ca1889";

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

  if (!armed || !ready || !mayLoadAssistant(choices)) return null;

  return (
    <Script
      id="limova-chatbot-loader"
      src={LIMOVA_SRC}
      data-connection-id={LIMOVA_CONNECTION_ID}
      strategy="lazyOnload"
    />
  );
}
