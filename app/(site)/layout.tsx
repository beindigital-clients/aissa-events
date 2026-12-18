import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { LimovaChatbot } from "@/components/site/limova-chatbot";
import { ConsentBanner } from "@/components/site/consent-banner";
import { HashScroller } from "@/components/site/hash-scroller";
import { getSiteSettings } from "@/lib/sanity/site";

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await getSiteSettings();

  return (
    <div className="flex min-h-screen flex-col">
      {/* Lien d'évitement : premier élément focalisable, visible seulement au clavier. */}
      <a
        href="#contenu"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[60] focus-visible:rounded-full focus-visible:bg-ink focus-visible:px-6 focus-visible:py-3 focus-visible:font-sans focus-visible:text-[13px] focus-visible:font-medium focus-visible:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
      >
        Aller au contenu
      </a>
      {/* Le bandeau est fixe : sa place dans le DOM ne change pas son affichage, mais
          le met juste après le lien d'évitement dans l'ordre de tabulation, avant l'en-tête. */}
      <ConsentBanner />
      <SiteHeader settings={settings} />
      <main id="contenu" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
        {children}
      </main>
      <SiteFooter settings={settings} />
      <LimovaChatbot />
      <HashScroller />
    </div>
  );
}
