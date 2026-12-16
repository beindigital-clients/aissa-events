"use client";

import Script from "next/script";
import { useEffect, useState } from "react";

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
 * Widget Limova (chatbot). Le script pèse environ 2 Mo (PERF-001) : le charger au
 * `onload` faisait passer le LCP mobile de 1,1 s à 16 s. Il n'est donc monté qu'au
 * premier geste du visiteur ; le script externe injecte ensuite son propre bouton
 * flottant dans le DOM.
 *
 * Le domaine `limova-web-sltj.onrender.com` est autorisé dans la CSP
 * (`script-src` + `connect-src`) — cf. `next.config.ts`.
 */
export function LimovaChatbot() {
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

  if (!armed) return null;

  return (
    <Script
      id="limova-chatbot-loader"
      src={LIMOVA_SRC}
      data-connection-id={LIMOVA_CONNECTION_ID}
      strategy="afterInteractive"
    />
  );
}
