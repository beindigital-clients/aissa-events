import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/**"],
    rules: {
      // les vraies fonctions Convex et l'heure de Paris passent par des points communs
      "no-restricted-imports": ["error", { paths: [{ name: "convex/react", importNames: ["useMutation"], message: "Utilisez `useSave` de @/lib/save : il affiche l'erreur et propose d'annuler." }] }],
    },
  },
  {
    files: ["convex/**/*.ts"],
    ignores: ["convex/_generated/**", "convex/lib/functions.ts", "convex/auth.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/_generated/server"], importNames: ["query", "mutation", "action"], message: "Importez query, mutation et action de ./lib/functions : elles vérifient qui appelle." }] }],
    },
  },
  globalIgnores([".next/**", "out/**", "next-env.d.ts", "convex/_generated/**", "desktop/dist/**", "desktop/release/**", "desktop/node_modules/**", "test-results/**", "playwright-report/**"]),
  { files: ["e2e/**"], rules: { "react-hooks/rules-of-hooks": "off", "no-empty-pattern": "off" } },
]);
