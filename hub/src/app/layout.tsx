import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/fraunces";
import "./globals.css";
import { Providers } from "@/components/shell/providers";

export const metadata: Metadata = { title: { default: "Hub Aïssa Events", template: "%s, Aïssa Events" }, description: "Demandes, devis, événements et site d'Aïssa Events.", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#150e19" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
