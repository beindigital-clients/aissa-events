import type { Page } from "@playwright/test";
import { expect, test as base, type Hub } from "./support";

/** Appelle une fonction en tant qu'Aïssa, sans passer par l'écran : l'espace client, lui, se teste sans connexion. */
type Team = { call: <T>(kind: "query" | "mutation" | "action", path: string, args: unknown) => Promise<T>; open: (name: string) => Promise<{ url: string; quote: string; event: string }> };
async function teamOf(hub: Hub): Promise<Team> {
  const origin = `http://127.0.0.1:${/e(\d+)\./.exec(hub.url)![1]}`;
  let jwt = "";
  const call: Team["call"] = async (kind, path, args) => {
    const r = await fetch(`${origin}/api/${kind}`, { method: "POST", headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) }, body: JSON.stringify({ path, args: [args] }) });
    const j = (await r.json()) as { status: string; value: never };
    if (j.status !== "success") throw new Error(`${path} : ${JSON.stringify(j)}`);
    return j.value;
  };
  const { session } = await call<{ session: string }>("mutation", "auth:signIn", { email: "aissa@example.com", password: "essai-hub-2027" });
  jwt = (await call<{ jwt: string }>("action", "auth:token", { session })).jwt;
  const open: Team["open"] = async (name) => {
    const href = (await call<{ href: string }[]>("query", "nav:search", { term: name })).find((x) => x.href.startsWith("/evenements/"))!.href;
    const event = href.split("/").pop()!;
    const { quote } = await call<{ quote: { _id: string; portal: string } }>("query", "dossier:get", { id: event });
    return { url: quote.portal, quote: quote._id, event };
  };
  return { call, open };
}

/** Les messages partent après quinze secondes. */
const MAIL = { timeout: 30_000 };
/** `client` : un téléphone sans connexion au hub, dont la console reste sans erreur, hors refus du serveur expliqués à l'écran. */
const test = base.extend<{ team: Team; client: Page }>({
  team: async ({ hub }, use) => use(await teamOf(hub)),
  client: async ({ browser }, use) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/^\[CONVEX .*ConvexError/.test(m.text()) && errors.push(m.text()));
    await use(page);
    expect(errors, "la console reste sans erreur").toEqual([]);
    await ctx.close();
  },
});

test("lire, signer, puis trouver comment payer", async ({ client, hub, team }) => {
  const { url, quote } = await team.open("Inès");
  await client.goto(url);
  await expect(client.getByRole("heading", { level: 1, name: /Inès/ })).toBeVisible();
  await client.getByRole("button", { name: "Signer le devis et le contrat" }).click();
  await expect(client.getByRole("alert").first()).toBeVisible();
  await client.getByLabel("Votre prénom et votre nom").fill("Inès Exemple");
  await client.getByLabel(/J'ai lu le devis et le contrat/).check();
  await client.getByRole("button", { name: "Signer le devis et le contrat" }).dblclick();
  await expect(client.getByRole("heading", { name: /c'est signé. Reste à régler votre acompte/ })).toBeVisible();
  await expect(client.getByText("2 390 €").first()).toBeVisible();
  await expect.poll(async () => (await hub.mails()).map((m) => m.to[0]).sort(), MAIL).toEqual(expect.arrayContaining(["contact@example.com", "inesetyanis@example.com"]));
  const pdf = client.waitForEvent("download");
  await client.getByRole("button", { name: "Télécharger la facture" }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  const { quote: q } = await team.call<{ quote: { signature: { name: string; ip?: string; userAgent?: string } } }>("query", "quotes:get", { id: quote });
  expect(q.signature).toMatchObject({ name: "Inès Exemple", ip: expect.any(String), userAgent: expect.stringContaining("Mozilla") });
});

test("un devis modifié pendant la lecture se relit avant de se signer", async ({ client, team }) => {
  const { url, quote } = await team.open("Inès");
  await client.goto(url);
  await client.getByLabel("Votre prénom et votre nom").fill("Inès Exemple");
  const { value: id } = await team.call<{ value: string }>("mutation", "quotes:newVersion", { id: quote });
  const { draft } = await team.call<{ draft: { discountCents: number } }>("query", "quotes:editor", { id });
  await team.call("mutation", "quotes:save", { id, draft: { ...draft, discountCents: 20_000 } });
  await team.call("mutation", "quotes:send", { id });
  await expect(client.getByText("vient de modifier cette proposition")).toBeVisible();
  await expect(client.getByRole("button", { name: "Signer le devis et le contrat" })).toHaveCount(0);
  await client.getByRole("button", { name: "J'ai relu, continuer" }).click();
  await client.getByLabel("Votre prénom et votre nom").fill("Inès Exemple");
  await client.getByLabel(/J'ai lu le devis et le contrat/).check();
  await client.getByRole("button", { name: "Signer le devis et le contrat" }).click();
  await expect(client.getByRole("heading", { name: /c'est signé/ })).toBeVisible();
  await expect(client.getByText("4 680 €").first()).toBeVisible();
});

test("accepter une modification, déposer l'attestation, annoncer ses invités et son style", async ({ client, hub, team }) => {
  await client.goto((await team.open("Salma")).url);
  await expect(client.getByRole("heading", { name: "Une modification à accepter" })).toBeVisible();
  await client.getByRole("button", { name: "Accepter la modification" }).click();
  await expect(client.getByRole("heading", { name: "Une modification à accepter" })).toHaveCount(0);
  const block = client.locator("#assurance");
  await block.locator("input[type=file]").setInputFiles({ name: "faux.pdf", mimeType: "application/pdf", buffer: Buffer.from("bonjour") });
  await expect(block.getByText("Ce fichier n'est ni une photo ni un PDF")).toBeVisible();
  await block.locator("input[type=file]").setInputFiles({ name: "attestation.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 essai") });
  await expect(block.getByText("Attestation reçue, en cours de vérification.")).toBeVisible();

  await client.goto((await team.open("Afterwork")).url);
  await client.getByRole("button", { name: "Un invité de plus" }).click();
  await client.getByRole("button", { name: "Confirmer ce nombre" }).click();
  await expect(client.getByText("Vous avez annoncé 46 invités au lieu de 45.")).toBeVisible();

  await client.goto((await team.open("Liam")).url);
  await client.getByRole("radio", { name: /Bohème/ }).check({ force: true });
  await client.getByRole("button", { name: "Enregistrer mon choix" }).click();
  await expect(client.getByText("Vous avez choisi le style Bohème.")).toBeVisible();
  await expect.poll(async () => (await hub.mails()).map((m) => m.subject).join(" | "), MAIL).toMatch(/modification.*attestation.*46 invités au lieu de 45.*style Bohème/);
});

test("poser une question, puis ne pas donner suite avec un motif", async ({ client, hub, team }) => {
  await client.goto((await team.open("Inès")).url);
  await client.getByLabel("Votre message à Aïssa").fill("Peut-on venir la veille ?");
  await client.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(client.getByText("Votre message est bien parti.")).toBeVisible();
  await client.getByRole("button", { name: "Ne pas donner suite à cette proposition" }).click();
  await client.getByLabel("Pourquoi ? (facultatif)").fill("Trop loin");
  await client.getByRole("button", { name: "Confirmer", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Vous n'avez pas donné suite à cette proposition." })).toBeVisible();
  await expect.poll(async () => (await hub.mails()).map((m) => m.text).join("\n"), MAIL).toMatch(/la veille[\s\S]*Trop loin/);
});

test("l'aperçu n'enregistre rien, un mauvais lien n'apprend rien", async ({ client, hub, team }) => {
  const { url } = await team.open("Afterwork");
  await client.goto(`${url}?apercu=1`);
  await expect(client.getByText("Aperçu de l'espace client.")).toBeVisible();
  await client.getByRole("button", { name: "Confirmer ce nombre" }).click();
  await expect(client.getByText("Aperçu : rien n'est enregistré.")).toBeVisible();
  await expect(client.getByText("c'est confirmé")).toHaveCount(0);
  expect(await hub.mails()).toEqual([]);
  await client.goto(`${hub.url}/espace/${"a".repeat(43)}`);
  await expect(client.getByText("Ce lien n'est plus valable.")).toBeVisible();
  await expect(client.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(client.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
});

test("sans réseau, la page prévient et rien ne part", async ({ browser, hub, team }) => {
  // la coupure écrit des erreurs réseau dans la console : page à part, sans ce contrôle
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fr-FR" })).newPage();
  await page.goto((await team.open("Afterwork")).url);
  await expect(page.getByRole("button", { name: "Confirmer ce nombre" })).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Confirmer ce nombre" }).click();
  await expect(page.getByText("Rien n'est parti : réessayez quand le réseau revient.")).toBeVisible();
  await expect(page.getByText("Connexion internet perdue.")).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText("Connexion internet perdue.")).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole("button", { name: "Confirmer ce nombre" }).click();
  await expect(page.getByText("45 invités, c'est confirmé.").first()).toBeVisible();
  await expect.poll(async () => (await hub.mails()).length, MAIL).toBe(1);
  await page.context().close();
});
