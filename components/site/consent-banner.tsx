"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { ANALYTICS_ENABLED } from "@/lib/analytics";
import {
  choose,
  getServerSnapshot,
  getSnapshot,
  reopenPreferences,
  subscribe,
} from "@/lib/consent-store";

const MANAGE_BUTTON_ID = "consent-manage";

// « Accepter » et « Refuser » ont exactement le même poids visuel.
const CHOICE_BUTTON =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-ink px-5 py-3 font-sans text-[12px] font-medium uppercase tracking-[0.2em] text-ink transition-colors hover:bg-ink hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bordeaux";

function useConsent() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Bandeau de consentement à la mesure d'audience (PostHog). Absent si PostHog
 * n'est pas configuré : il n'y a alors rien à accepter.
 */
export function ConsentBanner() {
  const { ready, choice, reopened } = useConsent();
  const visible = ANALYTICS_ENABLED && ready && (choice === null || reopened);
  const ref = useRef<HTMLElement>(null);

  // Réouverture depuis le pied de page : le focus clavier va sur le bandeau.
  useEffect(() => {
    if (visible && reopened) ref.current?.focus();
  }, [visible, reopened]);

  if (!visible) return null;

  const decide = (value: "accepted" | "refused") => {
    const wasReopened = reopened;
    choose(value);
    if (wasReopened) {
      // Le bandeau disparaît : le focus revient sur le bouton du pied de page.
      requestAnimationFrame(() =>
        document.getElementById(MANAGE_BUTTON_ID)?.focus(),
      );
    }
  };

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label="Préférences de confidentialité"
      className="fixed inset-x-3 bottom-3 z-[60] rounded-2xl border border-ink/15 bg-cream p-5 text-ink shadow-xl outline-hidden sm:inset-x-auto sm:bottom-6 sm:left-6 sm:max-w-[26rem]"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-bordeaux">
        Mesure d&apos;audience
      </p>
      <p className="mt-3 text-[14px] leading-[1.6]">
        Avec votre accord, nous mesurons l&apos;audience du site avec PostHog
        (pages vues, clics) pour l&apos;améliorer. Sans votre accord, aucune
        mesure n&apos;est faite.{" "}
        <Link
          href="/politique-confidentialite"
          className="underline underline-offset-2 hover:text-bordeaux"
        >
          En savoir plus
        </Link>
      </p>
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          className={CHOICE_BUTTON}
          onClick={() => decide("refused")}
        >
          Refuser
        </button>
        <button
          type="button"
          className={CHOICE_BUTTON}
          onClick={() => decide("accepted")}
        >
          Accepter
        </button>
      </div>
    </section>
  );
}

/** Lien « Gérer mes cookies » du pied de page : rouvre le bandeau. */
export function ConsentManageButton() {
  if (!ANALYTICS_ENABLED) return null;
  return (
    <button
      id={MANAGE_BUTTON_ID}
      type="button"
      onClick={reopenPreferences}
      className="min-h-6 py-1 text-left uppercase transition-colors hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-soft"
    >
      Gérer mes cookies
    </button>
  );
}
