import type { Metadata } from "next";
import { env } from "@/env";
import { urlForImageString } from "@/lib/sanity/image";
import type { SanityImageSource } from "@sanity/image-url";
import type { Seo } from "@/sanity.types";

/**
 * Image Open Graph par défaut : PNG 1200×630 servi par `app/og/default/route.tsx`
 * (compatible LinkedIn / Twitter / Slack). `buildMetadata` la référence quand ni
 * Sanity ni la page ne fournissent d'image.
 *
 * Elle doit être ajoutée explicitement : le bloc `openGraph` d'une page remplace
 * celui du segment parent, donc une image fichier (`opengraph-image.tsx`) du
 * segment `(site)` ne serait plus annoncée sur les pages internes.
 */
export const DEFAULT_OG_IMAGE = {
  url: "/og/default",
  width: 1200,
  height: 630,
  alt: "Aïssa Events — Wedding planner & agence événementielle à Émerainville",
};

/**
 * Vrai si le titre nomme déjà la marque, quelle que soit la saisie dans Sanity :
 * casse, tréma absent ou tréma décomposé (NFD).
 */
function namesBrand(title: string): boolean {
  const plain = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  return plain.includes("aissa events");
}

type FallbackImage = {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
};

export function buildMetadata({
  seo,
  fallbackTitle,
  fallbackDescription,
  pathname,
  fallbackImage,
}: {
  seo?: Seo | null;
  fallbackTitle?: string;
  fallbackDescription?: string;
  pathname?: string;
  /**
   * Image OG/Twitter à utiliser si `seo.ogImage` est absent.
   * URL absolue ou chemin relatif au site. Si omis, on retombe sur
   * `DEFAULT_OG_IMAGE`.
   */
  fallbackImage?: FallbackImage;
}): Metadata {
  const title = seo?.title ?? fallbackTitle;
  const description = seo?.description ?? fallbackDescription;

  const baseUrl = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const url = pathname ? `${baseUrl}${pathname}` : undefined;

  // 1. Image Sanity SEO si dispo
  // 2. Sinon image passée par la page (ex: hero d'un article)
  // 3. Sinon : image par défaut `/og/default` (PNG 1200×630). On ne peut pas
  //    compter sur une image fichier du segment parent : l'`openGraph` de la
  //    page la remplace (FON-010).
  const sanityOg =
    seo?.ogImage && (seo.ogImage as { asset?: unknown }).asset
      ? urlForImageString(
          seo.ogImage as SanityImageSource,
          { width: 1200, height: 630, quality: 80, format: "jpg" },
        )
      : null;

  const fb = fallbackImage;
  const fbAbsoluteUrl = fb
    ? fb.url.startsWith("http")
      ? fb.url
      : `${baseUrl}${fb.url.startsWith("/") ? "" : "/"}${fb.url}`
    : null;

  const ogImageEntry = sanityOg
    ? {
        url: sanityOg,
        width: 1200,
        height: 630,
        alt: title ?? fb?.alt ?? "Aïssa Events",
      }
    : fb && fbAbsoluteUrl
      ? {
          url: fbAbsoluteUrl,
          width: fb.width ?? 1200,
          height: fb.height ?? 630,
          alt: fb.alt ?? title ?? "Aïssa Events",
        }
      : {
          url: `${baseUrl}${DEFAULT_OG_IMAGE.url}`,
          width: DEFAULT_OG_IMAGE.width,
          height: DEFAULT_OG_IMAGE.height,
          alt: title ?? DEFAULT_OG_IMAGE.alt,
        };

  const twitterImage = ogImageEntry.url;

  return {
    // Un titre qui nomme déjà la marque ne reçoit pas le suffixe du gabarit
    // racine (« %s | Aïssa Events »), sinon la marque apparaît deux fois (FON-015).
    title: title && namesBrand(title) ? { absolute: title } : title,
    description,
    alternates: url ? { canonical: url } : undefined,
    robots: seo?.noindex ? { index: false, follow: false } : undefined,
    openGraph: {
      title: title ?? undefined,
      description: description ?? undefined,
      type: "website",
      locale: "fr_FR",
      url,
      images: [ogImageEntry],
    },
    twitter: {
      card: "summary_large_image",
      title: title ?? undefined,
      description: description ?? undefined,
      images: [twitterImage],
    },
  };
}
