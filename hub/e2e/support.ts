import { spawn, type ChildProcess } from "node:child_process";
import { test as base, expect, type Page } from "@playwright/test";

export type Mail = { to: string[]; subject: string; text: string; html: string };
export interface Hub {
  /** Adresse de l'application reliée aux données de ce test. */
  url: string;
  /** Messages envoyés depuis le début du test. */
  mails: () => Promise<Mail[]>;
  /** Appelle une fonction Convex, interne ou publique, sans passer par l'écran. */
  run: <T = unknown>(path: string, kind: "query" | "mutation" | "action", args?: unknown) => Promise<T>;
  /** Remet les données de départ ; `null` : hub vide, comme le premier jour. */
  reset: (seed: string | null) => Promise<void>;
}
const post = async (url: string, body: unknown) => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url} : ${r.status} ${await r.text()}`);
  return r.json().catch(() => null);
};

/** `hub` : données neuves à chaque test. `app` : page déjà connectée en tant qu'Aïssa, qui échoue si la console montre une erreur. */
export const test = base.extend<{ hub: Hub; app: Page }, { backend: { origin: string; port: number } }>({
  backend: [
    async ({}, use, info) => {
      const port = Number(process.env.E2E_PORT ?? 3300) + info.parallelIndex;
      const child: ChildProcess = spawn("node_modules/.bin/tsx", ["scripts/essai.ts", "--serveur"], { env: { ...process.env, ESSAI_CONVEX_PORT: String(port) }, stdio: ["ignore", "ignore", "inherit"] });
      const origin = `http://127.0.0.1:${port}`;
      for (let i = 0; ; i++) {
        if (await fetch(`${origin}/__health`).then((r) => r.ok, () => false)) break;
        if (i > 100) throw new Error("Les données d'essai ne démarrent pas.");
        await new Promise((r) => setTimeout(r, 200));
      }
      await use({ origin, port });
      child.kill();
    },
    { scope: "worker" },
  ],
  hub: async ({ backend }, use) => {
    const reset = async (seed: string | null) => void (await post(`${backend.origin}/__reset`, { seed }));
    await reset("seed:demo");
    await use({
      url: `http://e${backend.port}.localhost:3100`,
      mails: async () => (await fetch(`${backend.origin}/__mail`)).json() as Promise<Mail[]>,
      run: (path, kind, args = {}) => post(`${backend.origin}/__run`, { path, kind, args }) as never,
      reset,
    });
  },
  app: async ({ hub, page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await signIn(page, hub);
    await use(page);
    expect(errors, "la console reste sans erreur").toEqual([]);
  },
});
export async function signIn(page: Page, hub: Hub): Promise<void> {
  await page.goto(`${hub.url}/connexion`);
  await page.getByLabel("Adresse e-mail").fill("aissa@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("essai-hub-2027");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(`${hub.url}/`);
  await page.locator("#contenu").waitFor();
}
export { expect };
