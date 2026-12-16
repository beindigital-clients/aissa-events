import { clearAnalyticsTraces, startAnalytics } from "@/lib/analytics";
import { browserStorage, mayLoadAnalytics, readConsent } from "@/lib/consent";

/**
 * Point d'entrée client (Next.js 15.3+/16).
 *
 * PostHog ne démarre qu'après consentement : un visiteur qui n'a rien choisi,
 * ou qui a refusé, ne télécharge pas le script et n'envoie aucune requête vers
 * `/ingest`. Le premier « Accepter » démarre PostHog depuis le bandeau
 * (`components/site/consent-banner.tsx`) ; ce fichier ne couvre que les
 * visiteurs qui ont déjà accepté lors d'une visite précédente.
 *
 * Les **pages vues** et l'**autocapture** (clics, formulaires) restent activées
 * une fois le consentement donné. L'ingestion passe par le reverse-proxy
 * `/ingest` (rewrites dans next.config), compatible avec la CSP du site.
 *
 * Garde : tant que `NEXT_PUBLIC_POSTHOG_KEY` n'est pas défini, rien ne démarre.
 */
if (mayLoadAnalytics(readConsent(browserStorage()))) {
  startAnalytics();
} else {
  // Choix refusé, absent ou expiré : on efface ce qu'un accord passé a laissé.
  clearAnalyticsTraces();
}
