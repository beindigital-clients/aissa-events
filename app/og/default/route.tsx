import { ImageResponse } from "next/og";

const size = { width: 1200, height: 630 };

/**
 * Image Open Graph par défaut (PNG 1200×630, compatible LinkedIn / Twitter /
 * Slack ; le SVG était rejeté par ces plateformes). Servie sur `/og/default`,
 * une URL stable que `buildMetadata` référence pour toutes les pages sans image
 * propre.
 *
 * Pourquoi une route et non plus `opengraph-image.tsx` : le bloc `openGraph`
 * d'une page enfant remplace entièrement celui du segment parent, donc l'image
 * fichier du segment `(site)` disparaissait de toutes les pages internes
 * (FON-010). Seule l'accueil la gardait. L'URL générée par le fichier portait
 * aussi un hash que l'on ne peut pas référencer à la main.
 *
 * Aucune donnée dynamique : générée au build sous `cacheComponents`. Pas de
 * `fontFamily: "serif"` : Satori ne reconnaît pas les familles CSS génériques.
 */
export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background:
            "linear-gradient(135deg, #2C1F33 0%, #3D2549 55%, #7A2E43 100%)",
          color: "#F4EFE6",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 22,
            letterSpacing: "0.28em",
            textTransform: "uppercase",
            color: "#D9B26F",
          }}
        >
          <div
            style={{
              width: 48,
              height: 1,
              background: "#D9B26F",
            }}
          />
          Aïssa Events
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 96,
              lineHeight: 1.02,
              letterSpacing: "-0.03em",
              fontWeight: 300,
              maxWidth: 980,
            }}
          >
            <div>Wedding planner &</div>
            <div>agence événementielle</div>
          </div>
          <div
            style={{
              fontSize: 34,
              fontStyle: "italic",
              color: "#D9B26F",
              maxWidth: 880,
            }}
          >
            Émerainville · Seine-et-Marne — depuis 2020
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            fontSize: 20,
            letterSpacing: "0.22em",
            textTransform: "uppercase",
            color: "rgba(244,239,230,0.7)",
          }}
        >
          <div>Espace Events · Mariage · Pro</div>
          <div>aissaevents.com</div>
        </div>
      </div>
    ),
    {
      ...size,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    },
  );
}
