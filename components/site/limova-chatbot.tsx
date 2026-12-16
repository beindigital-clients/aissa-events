"use client";

import Script from "next/script";
import { mayLoadAssistant } from "@/lib/consent";
import { useConsent } from "@/lib/consent-store";

const LIMOVA_SRC =
  "https://limova-web-sltj.onrender.com/scripts/chatbot-loader.js";
const LIMOVA_CONNECTION_ID = "9b0b1115-18a7-48b4-a3fb-986a57ca1889";

/**
 * Widget Limova (chatbot), chargé seulement avec l'accord du visiteur pour la
 * finalité « assistant virtuel » (bandeau de consentement).
 *
 * Pourquoi : le widget charge une iframe hébergée chez Render, qui embarque son
 * propre PostHog (identifiant enregistré dans le stockage de l'iframe) et un
 * suivi d'erreurs. Tout cela part dès le chargement de la page, sans geste du
 * visiteur. Sans accord, ni le script ni l'iframe ne se chargent.
 *
 * Chargé en `lazyOnload` pour ne pas pénaliser le LCP : le script externe
 * injecte son propre bouton flottant dans le DOM. Le domaine
 * `limova-web-sltj.onrender.com` est autorisé dans la CSP (`script-src` +
 * `connect-src`), cf. `next.config.ts`.
 */
export function LimovaChatbot() {
  const { ready, choices } = useConsent();
  if (!ready || !mayLoadAssistant(choices)) return null;

  return (
    <Script
      id="limova-chatbot-loader"
      src={LIMOVA_SRC}
      data-connection-id={LIMOVA_CONNECTION_ID}
      strategy="lazyOnload"
    />
  );
}
