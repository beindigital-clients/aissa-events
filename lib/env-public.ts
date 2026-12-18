/**
 * Variables d'environnement PUBLIQUES (préfixe NEXT_PUBLIC_), sûres pour les bundles client.
 *
 * Pourquoi un fichier à part : `env.ts` embarque aussi le schéma des variables SERVEUR
 * (noms de tous les secrets et leurs règles de format). Tout composant client ou module
 * partagé qui importait `@/env` livrait ce schéma à chaque visiteur dans un fichier
 * JavaScript public. Le code qui peut finir dans un bundle client importe ce fichier ;
 * `env.ts` reste réservé au code qui ne s'exécute que sur le serveur.
 *
 * Next.js remplace `process.env.NEXT_PUBLIC_X` à la compilation, seulement quand
 * la variable est écrite en toutes lettres : pas d'accès dynamique ici.
 */

const orDefault = (value: string | undefined, fallback: string): string =>
  value && value.length > 0 ? value : fallback;

export const publicEnv = {
  NEXT_PUBLIC_SANITY_PROJECT_ID: orDefault(process.env.NEXT_PUBLIC_SANITY_PROJECT_ID, "6ue0b6jo"),
  NEXT_PUBLIC_SANITY_DATASET: orDefault(process.env.NEXT_PUBLIC_SANITY_DATASET, "production"),
  NEXT_PUBLIC_SANITY_API_VERSION: orDefault(process.env.NEXT_PUBLIC_SANITY_API_VERSION, "2026-05-09"),
  NEXT_PUBLIC_DROPBOX_APP_KEY: process.env.NEXT_PUBLIC_DROPBOX_APP_KEY || undefined,
} as const;
