import type { NextConfig } from "next";

// Projet Sanity : sert à limiter l'optimiseur d'images à NOS images (voir `images` plus bas).
const sanityProjectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "6ue0b6jo";
const sanityDataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";

const securityHeaders = [
  // Pas de `includeSubDomains` ni de `preload` : ces deux options engagent TOUS les
  // sous-domaines du domaine (messagerie, outils internes) et la liste de préchargement
  // des navigateurs est quasi impossible à quitter. À ajouter seulement après décision
  // explicite sur le domaine définitif.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // `interest-cohort` (FLoC) est abandonné par les navigateurs : retiré.
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=()",
  },
];

/**
 * Content-Security-Policy pour le site public.
 *
 * Volontairement permissive sur `unsafe-inline` (scripts + styles) : Next.js
 * App Router injecte des chunks RSC inline et Tailwind/styled-components
 * génèrent du CSS inline. Une CSP avec nonce nécessiterait du middleware
 * stateful — à envisager dans une v2.
 *
 * Le studio Sanity (/studio) est exclu : il a besoin de connect/script/img
 * vers de nombreux endpoints Sanity + plugins (cf. config headers ci-dessous).
 */
// `unsafe-eval` : React l'exige seulement en développement (reconstruction des piles d'appels).
// La version de production n'en a pas besoin.
const scriptEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

const publicCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${scriptEval} https://limova-web-sltj.onrender.com`,
  "style-src 'self' 'unsafe-inline' https://limova-web-sltj.onrender.com",
  "img-src 'self' data: blob: https://cdn.sanity.io https://image.mux.com https://images.unsplash.com https://limova-web-sltj.onrender.com",
  "font-src 'self' data: https://limova-web-sltj.onrender.com",
  "media-src 'self' https://stream.mux.com",
  // YouTube (version sans cookie) et Vimeo : les deux seuls lecteurs que le lecteur
  // vidéo des réalisations sait intégrer (components/realisations/video-player.tsx).
  "frame-src https://calendly.com https://*.calendly.com https://stream.mux.com https://www.youtube-nocookie.com https://player.vimeo.com https://limova-web-sltj.onrender.com",
  // Upstash, HubSpot et Resend sont appelés depuis le serveur seulement : pas d'accès navigateur.
  "connect-src 'self' https://*.sanity.io https://*.apicdn.sanity.io https://stream.mux.com https://limova-web-sltj.onrender.com wss://limova-web-sltj.onrender.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  cacheComponents: true,
  // PostHog — proxy inverse d'ingestion analytics (same-origin → compatible CSP
  // stricte + résistant aux bloqueurs de pub). Voir instrumentation-client.ts.
  // Le projet PostHog est hébergé en région UE (EU Cloud) : une clé de projet UE
  // n'est acceptée que par les serveurs `eu.*`, jamais par `us.*`.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://eu-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://eu.i.posthog.com/:path*",
      },
    ];
  },
  images: {
    // AVIF en priorité (nettement plus net à poids égal que WebP/JPEG) —
    // corrige les images qui paraissaient adoucies après ré-optimisation.
    formats: ["image/avif", "image/webp"],
    qualities: [75, 90],
    remotePatterns: [
      {
        // Seulement les images de NOTRE projet et jeu de données Sanity.
        protocol: "https",
        hostname: "cdn.sanity.io",
        pathname: `/images/${sanityProjectId}/${sanityDataset}/**`,
      },
      {
        protocol: "https",
        hostname: "image.mux.com",
      },
      {
        // Photos Unsplash du portfolio d'accueil : chemins de la forme /photo-<id>.
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/photo-*",
      },
    ],
  },
  async redirects() {
    return [
      // Anciennes URLs renommées — 308 permanent pour ne pas casser les liens
      // déjà indexés / partagés et les CTAs Sanity historiques.
      {
        source: "/espace-emerainville",
        destination: "/espace-events",
        permanent: true,
      },
      // Page « Événements pro » renommée en « Entreprises » (directives cliente,
      // juillet 2026). 308 pour préserver le SEO et les liens déjà partagés.
      {
        source: "/evenements-pro",
        destination: "/entreprises",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      // Headers globaux sur toutes les routes
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      // Site public : autorise uniquement les iframes same-origin
      // (nécessaire pour la Presentation tool de Sanity qui charge les pages
      // depuis /studio). Bloque toujours les iframes tierces (anti-clickjacking).
      // + Content-Security-Policy strict (hors /studio qui a ses propres besoins).
      {
        source: "/((?!studio).*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Isole la fenêtre du site des pages tierces qui l'ouvrent (fuite via window.opener),
          // tout en gardant les popups ouverts par le site (Calendly, connexion).
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Content-Security-Policy", value: publicCsp },
        ],
      },
      // Studio Sanity : autorise les iframes internes (Mux, vision), pas d'indexation
      {
        source: "/studio/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
