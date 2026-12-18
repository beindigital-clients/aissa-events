"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ANALYTICS_ENABLED } from "@/lib/analytics";
import { ASSISTANT_ENABLED, NO_CONSENT, type ConsentChoices } from "@/lib/consent";
import {
  choose,
  closePreferences,
  reopenPreferences,
  useConsent,
} from "@/lib/consent-store";
import { cn } from "@/lib/utils";

const MANAGE_BUTTON_ID = "consent-manage";
const CONSENT_REQUIRED = ANALYTICS_ENABLED || ASSISTANT_ENABLED;

// Les trois boutons ont exactement le même poids visuel.
const CHOICE_BUTTON =
  "inline-flex min-h-11 w-full items-center justify-center sm:w-auto rounded-full border border-ink px-3 sm:px-5 py-3 font-sans text-[12px] font-medium uppercase tracking-[0.2em] text-ink transition-colors hover:bg-ink hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bordeaux";

/**
 * Bandeau de consentement aux services tiers : mesure d'audience (PostHog) et
 * assistant virtuel (Limova). Chaque finalité est refusée par défaut. Une
 * finalité n'est proposée que si son service est actif sur le site.
 */
export function ConsentBanner() {
  const { ready, choices, reopened } = useConsent();
  const visible = CONSENT_REQUIRED && ready && (choices === null || reopened);
  const ref = useRef<HTMLElement>(null);

  // Réouverture depuis le pied de page : le focus clavier va sur le bandeau.
  useEffect(() => {
    if (visible && reopened) ref.current?.focus();
  }, [visible, reopened]);

  if (!visible) return null;

  // Bandeau rouvert, fermé sans changer le choix : le focus revient au pied de page.
  const dismiss = () => {
    closePreferences();
    requestAnimationFrame(() =>
      document.getElementById(MANAGE_BUTTON_ID)?.focus(),
    );
  };

  const decide = (next: ConsentChoices) => {
    const wasReopened = reopened;
    choose(next);
    // Le bandeau disparaît avec le bouton cliqué : sans cela, le focus tombe sur <body>.
    requestAnimationFrame(() => {
      if (wasReopened) {
        // Le visiteur vient du pied de page : le focus y revient.
        document.getElementById(MANAGE_BUTTON_ID)?.focus();
        return;
      }
      // Premier choix : le focus va au contenu, sans faire défiler la page.
      const main = document.querySelector("main");
      main?.setAttribute("tabindex", "-1");
      main?.focus({ preventScroll: true });
    });
  };

  return (
    <BannerPanel
      panelRef={ref}
      initial={choices ?? NO_CONSENT}
      onDecide={decide}
      onDismiss={reopened && choices ? dismiss : undefined}
    />
  );
}

function BannerPanel({
  panelRef,
  initial,
  onDecide,
  onDismiss,
}: {
  panelRef: React.RefObject<HTMLElement | null>;
  initial: ConsentChoices;
  onDecide: (choices: ConsentChoices) => void;
  /** Défini seulement quand le bandeau est rouvert : Échap ou « Fermer » le referment. */
  onDismiss?: () => void;
}) {
  const [draft, setDraft] = useState<ConsentChoices>(initial);

  // Le bandeau est fixe : sans marge, un élément qui prend le focus au clavier peut
  // rester caché derrière lui (WCAG 2.4.11). On réserve sa hauteur tant qu'il est
  // affiché : marge de défilement pour le focus, et espace sous le pied de page pour
  // que le bas de la page puisse remonter au-dessus du bandeau.
  // L'attribut `data-consent-open` permet au CSS de dégager le reste de l'écran
  // (barres d'appel collantes, bouton du chatbot : cf. `app/globals.css`).
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const root = document.documentElement;
    const reserve = () => {
      // Place prise par le bandeau depuis le bas de l'écran, marge du téléphone comprise.
      const footprint = Math.ceil(window.innerHeight - panel.getBoundingClientRect().top);
      root.style.scrollPaddingBottom = `${footprint + 24}px`;
      document.body.style.paddingBottom = `${footprint}px`;
    };
    reserve();
    root.setAttribute("data-consent-open", "");
    const observer = new ResizeObserver(reserve);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      root.style.removeProperty("scroll-padding-bottom");
      document.body.style.removeProperty("padding-bottom");
      root.removeAttribute("data-consent-open");
    };
  }, [panelRef]);

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label="Préférences de confidentialité"
      onKeyDown={(event) => {
        if (event.key === "Escape" && onDismiss) {
          event.stopPropagation();
          onDismiss();
        }
      }}
      className="fixed inset-x-3 bottom-3 z-[60] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl border border-ink/15 bg-cream p-4 text-ink shadow-xl outline-hidden sm:inset-x-0 sm:bottom-0 sm:max-h-[70dvh] sm:rounded-none sm:border-x-0 sm:border-b-0 sm:px-0 sm:py-5"
    >
      {/* Le remplissage horizontal est dans le conteneur de 1440 px, comme celui du reste du site. */}
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 sm:gap-4 sm:px-14 wide:grid wide:grid-cols-[1fr_auto] wide:items-center wide:gap-x-12">
        <div className="flex flex-col gap-3 sm:gap-4">
          <div>
            <div className="flex items-center justify-between gap-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-bordeaux">
                Confidentialité
              </p>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="-my-3 -mr-2 inline-flex min-h-11 items-center px-2 font-mono text-[10px] uppercase tracking-[0.28em] text-ink/75 transition-colors hover:text-bordeaux focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bordeaux"
                >
                  Fermer
                </button>
              )}
            </div>
            <p className="mt-2 text-[14px] leading-[1.6] sm:mt-3">
              Sans votre accord, aucun service tiers ne se charge.{" "}
              <Link
                href="/politique-confidentialite"
                className="underline underline-offset-2 hover:text-bordeaux"
              >
                En savoir plus
              </Link>
            </p>
          </div>

          <div className="flex flex-col gap-1 wide:flex-row wide:gap-10 wide:[&>div]:flex-1">
            {ANALYTICS_ENABLED && (
              <PurposeSwitch
                id="consent-analytics"
                label="Mesure d'audience"
                hint="PostHog : pages vues et clics, pour améliorer le site."
                checked={draft.analytics}
                onChange={(analytics) => setDraft((d) => ({ ...d, analytics }))}
              />
            )}
            {ASSISTANT_ENABLED && (
              <PurposeSwitch
                id="consent-assistant"
                label="Assistant virtuel"
                hint="Un chatbot pour poser vos questions. Il charge un service externe."
                checked={draft.assistant}
                onChange={(assistant) => setDraft((d) => ({ ...d, assistant }))}
              />
            )}
          </div>
        </div>

        <div className="grid gap-2 min-[360px]:grid-cols-2 sm:flex sm:flex-row sm:flex-wrap wide:w-60 wide:flex-col wide:flex-nowrap">
          <button
            type="button"
            className={CHOICE_BUTTON}
            onClick={() => onDecide(NO_CONSENT)}
          >
            Tout refuser
          </button>
          <button
            type="button"
            className={CHOICE_BUTTON}
            onClick={() =>
              onDecide({
                analytics: ANALYTICS_ENABLED,
                assistant: ASSISTANT_ENABLED,
              })
            }
          >
            Tout accepter
          </button>
          <button
            type="button"
            className={cn(CHOICE_BUTTON, "min-[360px]:col-span-2 sm:col-auto")}
            onClick={() => onDecide(draft)}
          >
            Enregistrer mes choix
          </button>
        </div>
      </div>
    </section>
  );
}

function PurposeSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="relative flex min-h-11 items-start gap-3 py-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.checked)}
        className="relative z-10 size-6 shrink-0 cursor-pointer accent-bordeaux focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bordeaux"
      />
      <div className="text-[14px] leading-[1.4]">
        {/* Le nom accessible est le libellé seul ; le détail est une description.
            Le pseudo-élément étend la zone cliquable du libellé à toute la ligne. */}
        <label
          htmlFor={id}
          className="block cursor-pointer font-medium after:absolute after:inset-0"
        >
          {label}
        </label>
        <p id={`${id}-hint`} className="text-[13px] text-ink/75">
          {hint}
        </p>
      </div>
    </div>
  );
}

/** Lien « Gérer mes cookies » du pied de page : rouvre le bandeau. */
export function ConsentManageButton({ className }: { className?: string }) {
  if (!CONSENT_REQUIRED) return null;
  return (
    <button
      id={MANAGE_BUTTON_ID}
      type="button"
      onClick={reopenPreferences}
      className={cn(
        "min-h-6 py-1 text-left uppercase transition-colors hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-soft",
        className,
      )}
    >
      Gérer mes cookies
    </button>
  );
}
