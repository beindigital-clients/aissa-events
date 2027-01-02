import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Espace de travail scratch/collaboration (gitignoré, non livré).
    ".context/**",
    // Application de gestion : projet séparé, avec ses propres règles.
    "hub/**",
  ]),
]);

export default eslintConfig;
