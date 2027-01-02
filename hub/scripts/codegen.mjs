/**
 * Écrit `convex/_generated/api.d.ts` sans compte Convex : la liste des modules suffit. `npx convex dev` produit le même fichier
 * dès qu'un déploiement existe.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "convex");
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === "_generated" ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const modules = walk(root)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts") && !f.endsWith(".test.ts") && !/(schema|convex\.config|auth\.config)\.ts$/.test(f))
  .map((f) => relative(root, f).replace(/\\/g, "/").replace(/\.ts$/, ""))
  .sort();
const ident = (m) => m.replace(/[^a-zA-Z0-9]/g, "_");
const text = `/* eslint-disable */
/**
 * Generated \`api\` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run \`npx convex dev\` or \`pnpm codegen\`.
 * @module
 */

${modules.map((m) => `import type * as ${ident(m)} from "../${m}.js";`).join("\n")}

import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";

declare const fullApi: ApiFromModules<{
${modules.map((m) => `  ${/^[a-zA-Z0-9_]+$/.test(m) ? m : JSON.stringify(m)}: typeof ${ident(m)};`).join("\n")}
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
export declare const components: {};
`;
writeFileSync(join(root, "_generated", "api.d.ts"), text);
console.log(`${modules.length} modules`);
