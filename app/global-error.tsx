"use client";

/**
 * Dernier recours : erreur dans le layout racine lui-même (`app/layout.tsx`).
 * Next remplace alors tout le document, donc cette page porte son propre
 * `<html>` / `<body>`.
 *
 * Le layout racine n'est plus rendu : ni `globals.css`, ni les polices, ni
 * Tailwind ne sont chargés. Les styles sont donc écrits en ligne, avec les
 * couleurs de la marque et des polices système.
 *
 * `retry` (Next 16.3+) re-récupère le rendu serveur puis réinitialise la frontière.
 */
export default function GlobalError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="fr">
      <head>
        <title>Erreur | Aïssa Events</title>
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "#f4ede5",
          color: "#2c1f33",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          textAlign: "center",
        }}
      >
        <main style={{ maxWidth: 560 }}>
          {/* Seul ce bloc est annoncé par les lecteurs d'écran, pas les boutons. */}
          <div role="alert">
            <h1
              style={{
                margin: 0,
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontWeight: 300,
                fontSize: "clamp(30px, 6vw, 44px)",
                lineHeight: 1.1,
              }}
            >
              Une erreur est survenue
            </h1>
            <p style={{ margin: "20px 0 0", fontSize: 15, lineHeight: 1.7, color: "#5f515f" }}>
              Le site n&apos;a pas pu s&apos;afficher. Ce n&apos;est pas de votre
              faute : essayez de recharger la page.
            </p>
          </div>
          <div
            style={{
              marginTop: 36,
              display: "flex",
              flexWrap: "wrap",
              gap: 16,
              justifyContent: "center",
            }}
          >
            <button
              type="button"
              onClick={() => retry()}
              style={{
                cursor: "pointer",
                border: 0,
                borderRadius: 999,
                padding: "16px 28px",
                background: "#3d2549",
                color: "#f4ede5",
                font: "500 12px/1 system-ui, sans-serif",
                letterSpacing: "0.18em",
                textTransform: "uppercase",
              }}
            >
              Réessayer
            </button>
            {/* Lien classique (pas next/link) : recharge complète, le routeur client peut être en panne. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                borderRadius: 999,
                border: "1px solid rgba(61,37,73,0.3)",
                padding: "15px 28px",
                color: "#3d2549",
                font: "500 12px/1 system-ui, sans-serif",
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                textDecoration: "none",
              }}
            >
              Retour à l&apos;accueil
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
