import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { LimovaChatbot } from "@/components/site/limova-chatbot";
import { ConsentBanner } from "@/components/site/consent-banner";
import { getSiteSettings } from "@/lib/sanity/site";

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await getSiteSettings();

  return (
    <div className="flex min-h-screen flex-col">
      {/* Le bandeau est fixe : sa place dans le DOM ne change pas son affichage, mais
          le met en tête de l'ordre de tabulation, avant l'en-tête. */}
      <ConsentBanner />
      <SiteHeader settings={settings} />
      <main className="flex flex-1 flex-col">{children}</main>
      <SiteFooter settings={settings} />
      <LimovaChatbot />
    </div>
  );
}
