/**
 * Données structurées (schema.org) communes. Seuls des faits déjà publiés par le site
 * y figurent : nom, adresse et téléphone repris des JSON-LD existants (/mariage,
 * /entreprises, /espace-events), réseaux sociaux saisis dans Sanity. L'e-mail n'y est
 * volontairement pas : l'adresse de contact est en cours d'arbitrage (INT-008).
 */

export const SITE_NAME = "Aïssa Events";

const BUSINESS = {
  telephone: "+33661948859",
  address: {
    "@type": "PostalAddress",
    streetAddress: "35 Bd de Beaubourg",
    addressLocality: "Émerainville",
    postalCode: "77184",
    addressRegion: "Île-de-France",
    addressCountry: "FR",
  },
} as const;

const SCHEMA_CONTEXT = "https://schema.org";

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/$/, "");
}

/** Garde uniquement les URLs http(s) absolues, sans doublon. */
export function cleanSameAs(urls: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  for (const raw of urls) {
    const url = raw?.trim();
    if (url && /^https?:\/\//i.test(url)) seen.add(url);
  }
  return [...seen];
}

export function organizationJsonLd(baseUrl: string, sameAs: string[] = []) {
  const url = trimBase(baseUrl);
  return {
    "@context": SCHEMA_CONTEXT,
    "@type": "LocalBusiness",
    "@id": `${url}/#organization`,
    name: SITE_NAME,
    url,
    telephone: BUSINESS.telephone,
    address: BUSINESS.address,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

export function webSiteJsonLd(baseUrl: string) {
  const url = trimBase(baseUrl);
  return {
    "@context": SCHEMA_CONTEXT,
    "@type": "WebSite",
    "@id": `${url}/#website`,
    name: SITE_NAME,
    url,
    inLanguage: "fr-FR",
    publisher: { "@id": `${url}/#organization` },
  };
}

export type WebPageType = "WebPage" | "CollectionPage" | "Blog";

export function webPageJsonLd({
  baseUrl,
  path,
  type,
  name,
  description,
}: {
  baseUrl: string;
  path: string;
  type: WebPageType;
  name: string;
  description?: string | null;
}) {
  const url = trimBase(baseUrl);
  return {
    "@context": SCHEMA_CONTEXT,
    "@type": type,
    name,
    url: `${url}${path}`,
    inLanguage: "fr-FR",
    ...(description ? { description } : {}),
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url },
  };
}
