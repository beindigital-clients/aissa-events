import { Suspense } from "react";
import type { Metadata } from "next";
import { PortalPage } from "@/features/portal/portal";

// Le titre ne nomme personne : il reste dans l'historique du navigateur et les aperçus de lien.
export const metadata: Metadata = { title: { absolute: "Votre espace client, Aïssa Events" }, description: "Votre devis, votre contrat et la préparation de votre événement.", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense>
      <PortalPage token={token} />
    </Suspense>
  );
}
