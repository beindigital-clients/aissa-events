/**
 * Démarrage et arrêt de PostHog, après consentement uniquement.
 *
 * `posthog-js` est importé à la demande : un visiteur qui n'a pas accepté ne
 * télécharge pas le script et n'envoie aucune requête vers `/ingest`.
 * Ingestion via le reverse-proxy `/ingest` (rewrites dans next.config).
 */
import { isMeasuredPath } from "@/lib/consent";

type PostHog = typeof import("posthog-js").default;

let started: Promise<PostHog> | null = null;

export const ANALYTICS_ENABLED = Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY);

/** Chemin de la page affichée, ou `/` quand il n'y a pas de navigateur (rendu serveur, tests). */
function currentPath(): string {
  return (typeof window !== "undefined" && window.location?.pathname) || "/";
}

export function startAnalytics(): void {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  // Pages sans mesure (/studio, /catalogue) : on ne télécharge même pas PostHog.
  if (!started && !isMeasuredPath(currentPath())) return;

  if (!started) {
    const loading = import("posthog-js").then(({ default: posthog }) => {
      posthog.init(key, {
        api_host: "/ingest",
        ui_host:
          process.env.NEXT_PUBLIC_POSTHOG_UI_HOST ?? "https://eu.posthog.com",
        defaults: "2026-01-30",
        capture_exceptions: true, // Error Tracking (exceptions non gérées)
        debug: process.env.NODE_ENV === "development",
        // Navigation dans la page vers /studio ou /catalogue : plus aucun événement n'est envoyé.
        before_send: (event) => (isMeasuredPath(currentPath()) ? event : null),
      });
      return posthog;
    });
    started = loading;
    // Script bloqué (bloqueur de publicités) ou chargement raté : on pourra réessayer.
    loading.catch(() => {
      if (started === loading) started = null;
    });
  }

  // Visiteur qui avait refusé puis accepte : on lève l'opposition de PostHog.
  started
    .then((posthog) => {
      if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing();
    })
    .catch(() => {});
}

export function stopAnalytics(): void {
  if (!started) {
    clearAnalyticsTraces();
    return;
  }
  started
    .then((posthog) => {
      posthog.opt_out_capturing();
      clearAnalyticsTraces();
    })
    .catch(() => {});
}

/**
 * Efface l'identifiant et les données que PostHog avait enregistrés dans le
 * navigateur (clés `ph_*`, en stockage local, en stockage de session et en
 * cookie). On garde la clé `__ph_opt_in_out_*` : c'est elle qui mémorise
 * l'opposition.
 */
export function clearAnalyticsTraces(): void {
  if (typeof window === "undefined") return;
  for (const store of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[store];
      for (const name of Object.keys(storage)) {
        if (name.startsWith("ph_")) storage.removeItem(name);
      }
    } catch {
      // Stockage bloqué : rien à effacer.
    }
  }
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name?.startsWith("ph_")) {
      document.cookie = `${name}=; Max-Age=0; path=/`;
    }
  }
}
