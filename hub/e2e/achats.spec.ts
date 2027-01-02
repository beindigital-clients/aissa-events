import type { Page } from "@playwright/test";
import { expect, test } from "./support";

const panel = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });

test("une commande part par e-mail, se confirme, se facture avec un écart et se paie", async ({ hub, app }) => {
  await app.goto(`${hub.url}/achats`);
  await app.getByRole("button", { name: /^Envoyer, Ménage/ }).first().click();
  await expect(panel(app).getByLabel("Message")).toHaveValue(/Bonjour/);
  await button(app, "Envoyer l'e-mail").dblclick();
  await expect(app.getByText("Commande envoyée à Ménage Exemple.")).toBeVisible();
  await expect.poll(async () => (await hub.mails()).length, { timeout: 30_000 }).toBe(1);

  await app.goto(`${hub.url}/achats?etape=envoyees`);
  await app.getByRole("button", { name: "Ménage Exemple", exact: true }).first().click();
  await button(app, "Le prestataire a confirmé").click();
  await button(app, "Saisir la facture reçue").click();
  await panel(app).getByLabel("Montant HT de la facture").fill("95");
  await expect(panel(app).getByText("25 € de plus que la commande.")).toBeVisible();
  await panel(app).getByLabel("Numéro de la facture").fill("M-12");
  await button(app, "Enregistrer la facture").click();
  await button(app, "Marquer payée").click();
  await expect(panel(app).getByLabel("Payée le")).toBeVisible();
  await button(app, "Marquer payée").click();
  await expect(panel(app).locator("[aria-current=step]")).toHaveText("Payée");
  await app.getByRole("button", { name: "Annuler", exact: true }).first().click();
  await expect(panel(app).locator("[aria-current=step]")).toHaveText("Facture reçue");
});

test("le matériel qui manque se loue en un geste", async ({ hub, app }) => {
  await app.goto(`${hub.url}/materiel`);
  await expect(app.getByText("Il manque 2 × Mange-debout")).toBeVisible();
  await app.getByRole("button", { name: "Louer ce qui manque, Mange-debout" }).click();
  await expect(app.getByText("Commande de location préparée. Il reste à l'envoyer.")).toBeVisible();
  await app.goto(`${hub.url}/materiel`);
  await expect(app.getByRole("button", { name: "Chaise Napoléon", exact: true })).toBeVisible();
  await expect(app.getByText("Il manque 2 × Mange-debout")).toHaveCount(0);
  await app.goto(`${hub.url}/achats`);
  await expect(app.getByRole("button", { name: "Location Exemple", exact: true })).toBeVisible();
});

test("le catalogue vide s'importe, puis les coûts se remplissent", async ({ hub, page }) => {
  await hub.reset(null);
  await page.goto(hub.url);
  await page.getByLabel("Votre prénom et votre nom").fill("Aïssa");
  await page.getByLabel("Adresse e-mail").fill("aissa@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("essai-hub-2027");
  await page.getByRole("button", { name: "Créer mon accès" }).click();
  await page.locator("#contenu").waitFor();
  for (const [p, text] of [["prestataires", "Votre carnet est vide"], ["achats", "Aucune commande pour le moment"], ["materiel", "Aucun matériel enregistré"]]) {
    await page.goto(`${hub.url}/${p}`);
    await expect(page.getByText(text)).toBeVisible();
  }
  await page.goto(`${hub.url}/catalogue`);
  await page.getByRole("button", { name: /Importer/ }).click();
  await page.getByRole("button", { name: "Renseigner les coûts" }).click();
  await panel(page).getByLabel(/^DJ professionnel/).fill("280");
  await button(page, "Enregistrer").click();
  await page.getByRole("button", { name: "DJ professionnel", exact: true }).click();
  await expect(panel(page).getByText("280 €", { exact: true })).toBeVisible();
  await expect(panel(page).getByText(/^Marge HT/)).toBeVisible();
});

test("un prestataire s'ajoute au carnet avec son attestation", async ({ hub, app }) => {
  await app.goto(`${hub.url}/prestataires?nouveau=1`);
  await panel(app).getByLabel("Nom de l'entreprise").fill("Photo Exemple");
  await panel(app).getByLabel("Métier").click();
  await app.getByRole("option").first().click();
  await button(app, "Ajouter au carnet").click();
  await expect(app.getByRole("heading", { name: "Photo Exemple" })).toBeVisible();
  await app.getByRole("button", { name: "Ajouter", exact: true }).first().click();
  await panel(app).locator("input[type=file]").setInputFiles({ name: "attestation.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });
  await panel(app).locator("input[type=date]").fill("2020-01-01");
  await button(app, "Enregistrer").click();
  await expect(app.getByText("Assurance expirée").first()).toBeVisible();
});

test("une adresse vers une fiche disparue l'explique", async ({ hub, app }) => {
  for (const [path, text] of [["catalogue?fiche=abc", "Prestation introuvable"], ["materiel?fiche=abc", "Article introuvable"], ["achats?fiche=abc", "Commande introuvable"], ["prestataires/abc", "Ce prestataire n'existe plus"]]) {
    await app.goto(`${hub.url}/${path}`);
    await expect(app.getByText(text).first()).toBeVisible();
  }
});
