"use client";

import { ErrorContent } from "@/components/site/error-content";

/**
 * Page d'erreur de dernier niveau avant le layout racine : attrape les erreurs
 * de rendu que `app/(site)/error.tsx` ne voit pas (par exemple un échec dans
 * `(site)/layout.tsx`, ou les routes hors du groupe `(site)`).
 *
 * Rendue dans le layout racine uniquement (pas de header/footer du site), donc
 * `ErrorContent` est auto-suffisant, comme `NotFoundContent` pour `app/not-found.tsx`.
 */
export default function RootError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-cream text-ink">
      <ErrorContent retry={retry} />
    </div>
  );
}
