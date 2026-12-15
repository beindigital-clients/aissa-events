"use client";

import { ErrorContent } from "@/components/site/error-content";

/**
 * Erreur de rendu d'une page du site. Rendue à l'intérieur de
 * `(site)/layout.tsx` : l'en-tête et le pied de page restent affichés, le
 * visiteur peut naviguer ailleurs sans recharger.
 */
export default function SiteError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <ErrorContent retry={retry} />;
}
