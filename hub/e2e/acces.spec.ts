import { expect, signIn, test } from "./support";

test("première installation, déconnexion, puis connexion", async ({ hub, page }) => {
  await hub.reset(null);
  await page.goto(hub.url);
  await expect(page.getByRole("heading", { name: "Bienvenue dans votre hub" })).toBeVisible();
  await page.getByLabel("Votre prénom et votre nom").fill("Aïssa");
  await page.getByLabel("Adresse e-mail").fill("aissa@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("court");
  await page.getByRole("button", { name: "Créer mon accès" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "au moins" })).toBeVisible();
  await page.getByLabel("Mot de passe", { exact: true }).fill("essai-hub-2027");
  await page.getByRole("button", { name: "Créer mon accès" }).click();
  await expect(page.locator("#contenu")).toBeVisible();
  await page.getByRole("button", { name: "Aïssa" }).click();
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  await signIn(page, hub);
});

test("un mauvais mot de passe est refusé, un oubli se répare par e-mail", async ({ hub, page }) => {
  await page.goto(`${hub.url}/connexion`);
  await page.getByLabel("Adresse e-mail").fill("aissa@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("pas le bon du tout");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("L'adresse e-mail ou le mot de passe n'est pas le bon.")).toBeVisible();
  await page.getByRole("button", { name: "Mot de passe oublié" }).click();
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(page.getByRole("heading", { name: "Regardez vos e-mails" })).toBeVisible();
  await expect.poll(async () => (await hub.mails()).length).toBe(1);
  const link = /http\S+mot-de-passe#\S+/.exec((await hub.mails())[0].text)?.[0] ?? "";
  await page.goto(link);
  await page.getByLabel("Mot de passe", { exact: true }).fill("nouveau-hub-2027");
  await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(page.locator("#contenu")).toBeVisible();
});
test("le texte s'agrandit et la recherche trouve un client", async ({ app }) => {
  await app.getByRole("button", { name: "Aïssa" }).click();
  await app.getByRole("menuitem", { name: "Agrandir le texte" }).click();
  await expect(app.locator("html[data-large-text]")).toHaveCount(1);
  await app.keyboard.press("Control+k");
  await app.getByPlaceholder("Un client, un événement").fill("salma");
  await expect(app.getByRole("option", { name: /Henné de Salma.*Événement/ })).toBeVisible();
});
