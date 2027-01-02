import { defineConfig } from "@playwright/test";

/**
 * Parcours dans un vrai navigateur. Chaque file de tests a ses propres données (`e2e/support.ts`) et partage la même application.
 * Une application déjà lancée par `pnpm essai` est réutilisée.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [["list"]],
  use: { locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 1280, height: 800 }, screenshot: "only-on-failure" },
  webServer: {
    command: "node_modules/.bin/next dev -p 3100",
    url: "http://localhost:3100/connexion",
    reuseExistingServer: true,
    timeout: 120_000,
    env: { NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:3210", NEXT_PUBLIC_ESSAI: "1" },
  },
});
