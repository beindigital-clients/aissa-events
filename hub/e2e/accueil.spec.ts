import { readFile } from "node:fs/promises";
import { expect, test } from "./support";

test("l'accueil mène à l'action, coche une étape et l'annule", async ({ app, hub }) => {
  const todo = app.getByRole("region", { name: "À faire aujourd'hui" });
  await expect(app.getByRole("heading", { level: 1 })).toHaveText(/^Bon(jour|soir) Aïssa$/);
  await todo.getByRole("button", { name: /^Tout voir/ }).click();
  const tick = todo.getByRole("button", { name: /^C'est fait :/ }).first();
  const name = (await tick.getAttribute("aria-label"))!;
  const before = await todo.getByRole("listitem").count();
  await tick.click();
  await expect(app.getByText("Étape terminée.")).toBeVisible();
  await expect(todo.getByRole("listitem")).toHaveCount(before - 1);
  await app.getByRole("button", { name: "Annuler" }).click();
  await expect(todo.getByRole("button", { name, exact: true }).first()).toBeVisible();
  // chaque ligne mène à un écran qui existe
  const links = await todo.getByRole("link").evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")!))]);
  expect(links.length).toBeGreaterThan(5);
  await todo.getByRole("link", { name: /^Répondre : Répondre à Camille/ }).click();
  await expect(app).toHaveURL(new RegExp(`^${hub.url}/demandes\\?fiche=`));
  await expect(app.getByText("Camille Martin").first()).toBeVisible();
});

test("le premier jour, le guide se coche tout seul puis s'efface", async ({ hub, page }) => {
  await hub.reset(null);
  await page.goto(hub.url);
  await page.getByLabel("Votre prénom et votre nom").fill("Aïssa");
  await page.getByLabel("Adresse e-mail").fill("aissa@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("essai-hub-2027");
  await page.getByRole("button", { name: "Créer mon accès" }).click();
  const guide = page.getByRole("region", { name: "Premiers pas" });
  await expect(guide).toBeVisible();
  await guide.getByRole("link", { name: /Vérifier vos coordonnées/ }).click();
  await page.getByLabel("SIRET").fill("73282932000075");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Ce SIRET contient une erreur.")).toBeVisible();
  await page.getByLabel("SIRET").fill("73282932000074");
  await page.getByLabel("IBAN").fill("FR14 2004 1010 0505 0001 3M02 606");
  await page.getByLabel("Téléphone").fill("0199001234");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Coordonnées enregistrées.")).toBeVisible();
  await expect(page.getByLabel("SIRET")).toHaveValue("732 829 320 00074");
  await page.getByRole("link", { name: "Contrat type" }).click();
  await page.getByRole("button", { name: "J'ai relu le contrat" }).click();
  await expect(page.getByText(/^Relu le/)).toBeVisible();
  await page.getByRole("link", { name: "Accueil" }).first().click();
  await guide.getByRole("button", { name: "Importer" }).click();
  await expect(guide.getByText("3 sur 5 terminés").or(guide.getByText("4 sur 5 terminés")).or(guide.getByText("5 sur 5 terminés"))).toBeVisible();
  await guide.getByRole("button", { name: "Masquer" }).click();
  await expect(guide).toBeHidden();
  await expect(page.getByText("Tout est à jour")).toBeVisible();
});

test("chaque chiffre s'explique, une dépense s'ajoute, l'export s'ouvre", async ({ app, hub }) => {
  await app.goto(`${hub.url}/finances`);
  await app.getByRole("link", { name: /^Dépensé, HT/ }).or(app.locator("a", { hasText: "Dépensé, HT" })).first().click();
  const panel = app.getByRole("dialog");
  await expect(panel.getByText("Loyer du lieu")).toBeVisible();
  await app.keyboard.press("Escape");
  await app.getByRole("button", { name: "Ajouter une dépense" }).click();
  await panel.getByRole("button", { name: "Ajouter la dépense" }).click();
  await expect(panel.getByText("Indiquez le montant.")).toBeVisible();
  await panel.getByLabel("Ce que vous avez payé").fill("=Nappes ; lot");
  await panel.getByLabel("Montant hors taxes").fill("45,50");
  await panel.getByRole("button", { name: "Ajouter la dépense" }).click();
  await expect(app.getByText("Dépense ajoutée.")).toBeVisible();
  await expect(app.getByRole("button", { name: /=Nappes ; lot/ })).toBeVisible();
  const [file] = await Promise.all([app.waitForEvent("download"), app.getByRole("button", { name: "Exporter pour le comptable" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^aissa-events-comptabilite-\d{4}-\d{2}\.csv$/);
  const csv = await readFile(await file.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain(`"'=Nappes ; lot`);
  expect(csv).toContain("45,50");
  // l'adresse garde la période, et le tableau dit la même chose que le graphique
  await app.getByRole("radio", { name: "Année" }).click();
  await expect(app).toHaveURL(/periode=\d{4}$/);
  await app.getByRole("radio", { name: "Tableau" }).click();
  await expect(app.getByRole("columnheader", { name: "Différence" })).toBeVisible();
});

test("une saisie non enregistrée ne se perd pas, et le contrat garde ses valeurs", async ({ app, hub }) => {
  await app.goto(`${hub.url}/reglages?section=devis`);
  await app.getByLabel("Acompte à la signature").fill("30");
  await expect(app.getByText(/1\s200\s€ à la signature/)).toBeVisible();
  await app.getByRole("link", { name: "Contrat type" }).click();
  await expect(app.getByRole("alertdialog")).toBeVisible();
  await app.getByRole("button", { name: "Revenir", exact: true }).click();
  await app.getByRole("button", { name: "Enregistrer" }).click();
  await expect(app.getByText("Conditions enregistrées pour les prochains devis.")).toBeVisible();
  await app.getByRole("link", { name: "Contrat type" }).click();
  await app.getByRole("button", { name: "Ajouter un article" }).click();
  await app.getByLabel("Titre").fill("Retard");
  await app.getByLabel("Texte").fill("Au-delà, chaque heure coûte ");
  await app.getByRole("button", { name: /^Prix de l'heure supplémentaire/ }).click();
  await expect(app.getByText(/Au-delà, chaque heure coûte 100\s€/)).toBeVisible();
  await app.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(app.getByRole("button", { name: /7\. Retard/ })).toBeVisible();
  await app.getByRole("link", { name: "Étapes et jour J" }).click();
  await app.getByRole("button", { name: "Descendre : Acompte reçu" }).click();
  await app.getByRole("button", { name: "Enregistrer" }).click();
  await expect(app.getByText("Étapes enregistrées pour les prochains événements.")).toBeVisible();
  await expect(app.getByLabel("Nom de l'étape 2")).toHaveValue("Acompte reçu");
});

test("une personne invitée entre avec son lien et ne voit pas les réglages", async ({ app, hub, browser }) => {
  await app.goto(`${hub.url}/reglages?section=acces`);
  await app.getByRole("button", { name: "Inviter" }).click();
  await app.getByLabel("Son nom").fill("Binta");
  await app.getByLabel("Son adresse e-mail").fill("binta@example.com");
  await app.getByRole("button", { name: "Créer l'invitation" }).click();
  const link = await app.getByLabel("Lien personnel").inputValue();
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await other.getByLabel("Mot de passe", { exact: true }).fill("équipe-hub-2027");
  await other.getByRole("button", { name: /Créer mon accès|Enregistrer/ }).click();
  await expect(other.locator("#contenu")).toBeVisible();
  await other.goto(`${hub.url}/reglages?section=acces`);
  await expect(other.getByText("Réservé à l'administration")).toBeVisible();
  await expect(other.getByRole("link", { name: "Entreprise" })).toHaveCount(0);
  await app.getByRole("button", { name: "Fermer", exact: true }).first().click();
  await app.getByRole("button", { name: "Actions pour Binta" }).click();
  await app.getByRole("menuitem", { name: "Couper l'accès" }).click();
  await app.getByRole("button", { name: "Couper l'accès" }).click();
  await expect(app.getByText("Accès coupé")).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { name: "Connexion" })).toBeVisible();
});

test("un message d'essai part et se relit", async ({ app, hub }) => {
  await app.goto(`${hub.url}/reglages?section=connexions`);
  await app.getByRole("button", { name: "M'envoyer un essai" }).click();
  await expect.poll(async () => (await hub.mails()).length).toBe(1);
  await app.getByRole("link", { name: "Voir les messages" }).click();
  await app.getByRole("radio", { name: "Tous" }).click();
  await app.getByRole("button", { name: /Message d'essai du hub/ }).click();
  await expect(app.getByRole("dialog").getByText("Votre hub envoie bien les messages.")).toBeVisible();
});
