// Assemble `dist/`. L'adresse du hub est écrite dans l'application : HUB_URL=https://… npm run dist
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const url = process.env.HUB_URL;
if (!url) {
  console.error("Indiquez l'adresse du hub, par exemple : HUB_URL=https://hub.exemple.fr npm run dist");
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
await build({ entryPoints: [join(root, "src/main.ts")], outdir: dist, bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], define: { HUB_URL: JSON.stringify(url) }, logLevel: "warning" });
writeFileSync(join(dist, "offline.html"), readFileSync(join(root, "src/offline.html"), "utf8").replace("__HUB_URL__", new URL(url).origin));
copyFileSync(join(root, "assets/icon.png"), join(dist, "icon.png"));
