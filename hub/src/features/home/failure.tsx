"use client";

import { useEffect } from "react";
import { RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { EmptyState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ConvexError } from "convex/values";

/** Une page qui n'a pas pu s'afficher. Une erreur écrite pour la personne est montrée telle quelle ; les autres restent discrètes. */
export function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  const said = error instanceof ConvexError && typeof error.data === "string" ? error.data : null;
  return (
    <EmptyState
      icon={TriangleAlertIcon}
      title="Cette page n'a pas pu s'afficher"
      text={said ?? "Vos données ne sont pas touchées. Réessayez, puis revenez à l'accueil si cela continue."}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={retry}><RotateCcwIcon data-icon="inline-start" />Réessayer</Button>
          {/* un vrai chargement : l'application repart de zéro */}
          {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
          <Button variant="outline" onClick={() => window.location.assign("/")}>Revenir à l&apos;accueil</Button>
        </div>
      }
    />
  );
}
