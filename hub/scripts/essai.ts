/**
 * `pnpm essai` : ouvre le hub sur cet ordinateur avec des données fictives, sans compte Convex ni messagerie.
 * `pnpm essai --serveur` : seulement les données, à ouvrir sur http://e<port>.localhost:3100 à côté d'un essai déjà lancé.
 * `pnpm essai --vide` : commence par l'installation, comme le premier jour. Les messages « envoyés » se lisent sur /__mail.
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./essai/server";

const port = Number(process.env.ESSAI_CONVEX_PORT ?? 3210);
const appPort = Number(process.env.ESSAI_PORT ?? 3100);
const empty = process.argv.includes("--vide");
const serverOnly = process.argv.includes("--serveur");
const s = await startServer({ port, appUrl: serverOnly ? `http://e${port}.localhost:${appPort}` : `http://localhost:${appPort}`, seed: empty ? null : "seed:demo" });
console.log(`Données d'essai : ${s.origin}`);
if (serverOnly) console.log(`Application : http://e${port}.localhost:${appPort}`);
if (!empty) console.log("Connexion : aissa@example.com, mot de passe « essai-hub-2027 »");
if (!serverOnly) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const next = spawn(join(root, "node_modules/.bin/next"), ["dev", "-p", String(appPort)], { cwd: root, stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_CONVEX_URL: s.origin, NEXT_PUBLIC_ESSAI: "1" } });
  next.on("exit", (code) => process.exit(code ?? 0));
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => next.kill(sig));
}
