import { expect, test } from "./support";

/** La journée complète : ce que fait Aïssa dans le hub, ce que voit et signe la cliente sur son téléphone. */
test("d'une demande du site au dossier à jour, avec la cliente sur son téléphone", async ({ app, hub, browser }) => {
  test.setTimeout(180_000);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const client = await phone.newPage();
  const errors: string[] = [];
  client.on("pageerror", (e) => errors.push(e.message));
  client.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const noOverflow = async () => expect(await client.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // La demande devient un devis.
  await app.goto(`${hub.url}/demandes`);
  await app.getByRole("link", { name: "Préparer le devis" }).first().click();
  await expect(app.getByText("Demande de Nadia")).toBeVisible();
  await app.getByRole("button", { name: /Célébration Classic/ }).first().click();
  await app.getByLabel("Nom de l'événement").fill("Baptême de Noé");
  await app.getByLabel("Heure de début").fill("14:00");
  await app.getByLabel("Heure de fin").fill("22:00");
  await app.getByRole("button", { name: "Ajouter du catalogue" }).click();
  await app.getByRole("dialog").getByRole("button", { name: /^Traiteur/ }).click();
  await app.getByRole("button", { name: "Terminer" }).click();
  await app.getByRole("button", { name: "Envoyer au client" }).click();
  await app.getByRole("button", { name: "Envoyer le devis" }).click();
  await app.waitForURL(/fiche=/);
  const link = (await app.getByRole("link", { name: "Voir comme le client" }).getAttribute("href"))!.split("?")[0];
  await expect.poll(async () => (await hub.mails()).some((m) => m.text.includes(link)), { timeout: 30_000 }).toBe(true);

  // La cliente signe sur son téléphone.
  await client.goto(new URL(link, hub.url).href);
  await client.getByLabel("Votre prénom et votre nom").fill("Nadia Exemple");
  await client.getByLabel(/J'ai lu le devis et le contrat/).check();
  await noOverflow();
  await client.getByRole("button", { name: "Signer le devis et le contrat" }).click();
  await expect(client.getByRole("button", { name: "Signer le devis et le contrat" })).toBeHidden();

  // Le dossier existe ; l'acompte est payé.
  await app.goto(`${hub.url}/evenements?vue=planning`);
  await app.getByRole("link", { name: "Baptême de Noé" }).first().click();
  await expect(app.getByRole("heading", { level: 1, name: "Baptême de Noé" })).toBeVisible();
  await app.getByRole("tab", { name: "Finances" }).click();
  await app.getByRole("button", { name: "Marquer payée" }).first().click();
  await app.getByRole("dialog").getByRole("button", { name: "Marquer payée" }).click();
  await expect(app.getByRole("dialog")).toBeHidden();
  await expect(app.getByRole("tabpanel").getByText("Payée", { exact: true }).first()).toBeVisible();

  // Quatre invités de plus : la cliente accepte la modification.
  await app.getByRole("tab", { name: "Prestations", exact: true }).click();
  await app.getByRole("link", { name: "Modifier les prestations" }).first().click();
  await app.waitForURL(/modification/);
  await app.getByLabel("Invités").fill("44");
  await app.getByRole("button", { name: "Envoyer la modification" }).click();
  await app.getByRole("alertdialog").getByRole("button", { name: "Envoyer" }).click();
  await client.getByRole("button", { name: "Accepter la modification" }).click();
  await expect(client.getByRole("button", { name: "Accepter la modification" })).toBeHidden();
  await noOverflow();

  // Le dossier est à jour : invités, total et solde.
  await app.goto(`${hub.url}/evenements?vue=planning`);
  await app.getByRole("link", { name: "Baptême de Noé" }).first().click();
  await expect(app.locator("#contenu").getByText(/44 invités/).first()).toBeVisible();
  await app.getByRole("tab", { name: "Finances" }).click();
  await expect(app.getByRole("tabpanel").getByText(/2\s570\s€/).first()).toBeVisible();
  await expect(app.getByRole("tabpanel").getByText(/1\s345\s€/).first()).toBeVisible();

  expect(errors, "la console de la cliente reste sans erreur").toEqual([]);
  await phone.close();
});
