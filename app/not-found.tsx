import type { Metadata } from "next";
import {
  ConsentBanner,
  ConsentManageButton,
} from "@/components/site/consent-banner";
import { NotFoundContent } from "@/components/site/not-found-content";

export const metadata: Metadata = { title: "Page introuvable" };

/**
 * 404 globale (URL ne correspondant à aucune route). Rendue dans le root layout
 * uniquement (pas de header/footer du site), donc NotFoundContent est conçu
 * pour être auto-suffisant (CTA accueil + liens utiles).
 *
 * La mesure d'audience reste active ici (les liens cassés se repèrent par là) : la page
 * porte donc, comme le site, le bandeau de consentement et le lien « Gérer mes cookies »
 * (le pied de page du site, qui les fournit ailleurs, n'est pas rendu).
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-cream text-ink">
      {/* Le bandeau place le focus sur <main> après un choix : la page doit en avoir un. */}
      <main className="flex flex-1 flex-col">
        <NotFoundContent />
      </main>
      <div className="pb-8 text-center font-mono text-[11px] tracking-[0.2em] text-muted-ink">
        <ConsentManageButton className="hover:text-bordeaux focus-visible:outline-bordeaux" />
      </div>
      <ConsentBanner />
    </div>
  );
}
