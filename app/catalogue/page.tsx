import type { Metadata } from "next";
import { catalogueBody } from "./catalogue-body";
import { A4_WIDTH_PX } from "@/lib/format/page-zoom";
import { CataloguePageScale } from "./page-scale";
import { PrintButton } from "./print-button";
import "./catalogue.css";

export const metadata: Metadata = {
  title: "Catalogue 2026 — Espace Events Émerainville",
  description:
    "Catalogue 2026 de l'Espace Events Émerainville signé Aïssa Events : packs Célébration, packs Festivité, options à la carte, agencement, réservation.",
  robots: { index: false, follow: false },
};

export default function CataloguePage() {
  return (
    <div className="catalogue-shell" suppressHydrationWarning>
      {/* Pose le zoom avant le premier rendu des pages : sans cela elles s'affichent à
          pleine largeur puis se réduisent à l'hydratation (décalage de mise en page). `suppressHydrationWarning` : le script
          ajoute un attribut `style` que le serveur ne connaît pas. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `document.currentScript.parentElement.style.setProperty("--catalogue-zoom",Math.min(1,document.documentElement.clientWidth/${A4_WIDTH_PX}).toFixed(4))`,
        }}
      />
      <CataloguePageScale />
      <header className="catalogue-toolbar">
        <span className="brand">Aïssa Events · Catalogue 2026</span>
        <PrintButton />
      </header>
      <main dangerouslySetInnerHTML={{ __html: catalogueBody }} />
    </div>
  );
}
