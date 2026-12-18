/**
 * Résolution de l'URL publique du site (`NEXT_PUBLIC_SITE_URL`).
 *
 * Sans cette variable, canonical, og:url, sitemap, robots et JSON-LD pointeraient
 * vers http://localhost:3000. Le repli silencieux est donc réservé au développement
 * local ; ailleurs il est soit remplacé par l'URL réelle du déploiement, soit signalé.
 */

export const LOCAL_SITE_URL = "http://localhost:3000";

export type SiteUrlInput = {
  /** Valeur de NEXT_PUBLIC_SITE_URL (déjà nettoyée des chaînes vides). */
  siteUrl?: string;
  /** VERCEL_ENV : "production" | "preview" | "development" (absent hors Vercel). */
  vercelEnv?: string;
  /** VERCEL_URL : hôte du déploiement, sans schéma (absent hors Vercel). */
  vercelUrl?: string;
  nodeEnv?: string;
};

export type SiteUrlResolution = { url: string; warning?: string };

/**
 * - Variable posée : on la garde.
 * - Production Vercel sans variable : erreur, pour faire échouer le build.
 * - Aperçu Vercel : l'URL du déploiement (VERCEL_URL).
 * - Autre build de production (ex. `next build` en local) : repli local + avertissement.
 * - Développement : repli local silencieux.
 */
export function resolveSiteUrl(input: SiteUrlInput): SiteUrlResolution {
  if (input.siteUrl) return { url: input.siteUrl };

  if (input.vercelEnv === "production") {
    throw new Error(
      "NEXT_PUBLIC_SITE_URL est obligatoire en production : sans elle, canonical, sitemap, robots et JSON-LD pointent vers http://localhost:3000. Définissez-la dans les variables d'environnement Vercel (Production).",
    );
  }

  if (input.vercelEnv === "preview" && input.vercelUrl) {
    return { url: `https://${input.vercelUrl}` };
  }

  if (input.nodeEnv === "production") {
    return {
      url: LOCAL_SITE_URL,
      warning: `NEXT_PUBLIC_SITE_URL n'est pas définie : repli sur ${LOCAL_SITE_URL} (canonical, sitemap et JSON-LD incorrects hors développement).`,
    };
  }

  return { url: LOCAL_SITE_URL };
}
