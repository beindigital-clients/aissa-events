import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support";

const total = (p: Page): Locator => p.getByTestId("total");
const saved = (p: Page): Promise<void> => expect(p.getByRole("status").filter({ hasText: /^Enregistré$/ })).toBeVisible();
/** Les montants séparent les milliers par une espace fine. */
const euros = (s: string): RegExp => new RegExp(s.replace(/ /g, "\\s"));

test("préparer un devis, le retrouver après un rechargement, l'envoyer puis le signer sur papier", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/devis/nouveau`);
  await p.getByLabel("Date", { exact: true }).fill(`${new Date().getFullYear() + 1}-06-19`);
  await p.getByLabel("Invités").fill("40");
  await p.getByRole("button", { name: /Célébration Premium/ }).click();
  await expect(p.getByText("Espace Events libre")).toBeVisible();
  await expect(p.getByText("Choisissez le client pour enregistrer le brouillon")).toBeVisible();

  // sans client, rien n'est encore enregistré sur le serveur, mais rien ne se perd
  p.on("dialog", (d) => void d.accept());
  await p.reload();
  await expect(p.getByText("Votre saisie a été retrouvée")).toBeVisible();
  await expect(total(p)).toHaveText(euros("1 590 €"));

  await p.getByLabel("Client", { exact: true }).click();
  await p.getByPlaceholder("Nom, téléphone ou e-mail").fill("salma");
  await p.getByRole("option", { name: /Salma/ }).click();
  await p.getByLabel("Type d'événement").click();
  await p.getByRole("option", { name: "Anniversaire" }).click();
  await expect(p.getByLabel("Nom de l'événement")).toHaveValue("Anniversaire de Salma");
  await expect(p).toHaveURL(/\/devis\/.+\/modifier$/);

  await p.getByRole("button", { name: "Ajouter du catalogue" }).click();
  await p.getByRole("dialog").getByRole("button", { name: /^Traiteur/ }).click();
  await p.getByRole("button", { name: "Terminer" }).click();
  // les lignes « par personne » suivent le nombre d'invités
  await p.getByLabel("Invités").fill("46");
  await expect(p.getByLabel("Quantité, Traiteur")).toHaveValue("46");
  await expect(total(p)).toHaveText(euros("2 970 €"));
  await p.getByLabel("Remise").fill("70");
  await expect(total(p)).toHaveText(euros("2 900 €"));
  await saved(p);
  await p.reload();
  await expect(total(p)).toHaveText(euros("2 900 €"));

  await p.getByRole("radio", { name: "Aperçu client" }).click();
  await expect(p.locator('[data-espace="apercu"]').getByText(euros("2 900 €")).first()).toBeVisible();
  await expect(p.getByText("Cette proposition était valable")).toHaveCount(0);

  await p.getByRole("button", { name: "Envoyer au client" }).click();
  await p.getByRole("button", { name: "Envoyer le devis" }).click();
  const fiche = p.getByRole("dialog", { name: "Anniversaire de Salma" });
  await expect(fiche.getByText("Envoyé", { exact: true }).first()).toBeVisible();
  await expect.poll(async () => (await hub.mails()).filter((m) => m.subject.includes("Anniversaire de Salma")).length, { timeout: 30_000 }).toBe(1);

  await fiche.getByRole("button", { name: "Signé sur papier" }).click();
  await p.getByRole("button", { name: "Enregistrer la signature" }).click();
  await expect(p).toHaveURL(/\/evenements\//);
  await p.goto(`${hub.url}/devis?vue=factures`);
  await expect(p.getByRole("listitem").filter({ hasText: "Anniversaire de Salma" }).filter({ hasText: euros("1 450 €") })).toHaveCount(2);
});

test("une nouvelle version garde le lien du client et remplace l'ancienne à l'envoi", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/devis?etat=envoye`);
  await p.getByRole("button", { name: "Mariage d'Inès et Yanis" }).click();
  const before = await p.getByRole("link", { name: "Voir comme le client" }).getAttribute("href");
  await p.getByRole("button", { name: "Autres actions" }).click();
  await p.getByRole("menuitem", { name: "Préparer une nouvelle version" }).click();
  await expect(p.getByText(/Nouvelle version du devis D-\d{4}-005/)).toBeVisible();
  await p.getByRole("button", { name: "Retirer, DJ professionnel" }).click();
  await expect(total(p)).toHaveText(euros("4 380 €"));
  await p.getByRole("button", { name: "Annuler" }).click();
  await expect(total(p)).toHaveText(euros("4 780 €"));
  await p.getByRole("button", { name: "Retirer, DJ professionnel" }).click();
  await saved(p);
  await p.getByRole("button", { name: "Envoyer au client" }).click();
  await expect(p.getByText(/Cette version remplace le devis D-\d{4}-005/)).toBeVisible();
  await p.getByRole("button", { name: "Envoyer le devis" }).click();
  await expect(p).toHaveURL(/fiche=/);
  await expect(p.getByRole("link", { name: "Voir comme le client" })).toHaveAttribute("href", before!);
  await p.getByRole("button", { name: "Fermer" }).first().click();
  await p.getByRole("radio", { name: /Sans suite/ }).click();
  await expect(p.getByText("Remplacé")).toBeVisible();
});

test("modifier un devis signé : différence en direct, envoi, accord sur papier, solde ajusté", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/devis?etat=signe`);
  await p.getByRole("button", { name: "Baptême de Liam" }).click();
  await p.getByRole("link", { name: "Modifier les prestations" }).click();
  // le client a déjà annoncé 46 invités : la proposition part de là
  await expect(p.getByText("annonce 46 invités")).toBeVisible();
  const recap = p.getByRole("complementary", { name: "Récapitulatif" });
  await expect(recap.getByText(euros("1 615 €"))).toBeVisible();
  await p.getByLabel("Invités").fill("48");
  await expect(total(p)).toHaveText(euros("3 110 €"));
  await expect(recap.getByText("40 devient 48").first()).toBeVisible();
  await p.getByRole("button", { name: "Envoyer la modification" }).click();
  await p.getByRole("alertdialog").getByRole("button", { name: "Envoyer" }).click();
  await p.getByRole("button", { name: "Le client a donné son accord" }).click();
  await p.getByRole("button", { name: "Enregistrer l'accord" }).click();
  await expect(p).toHaveURL(/\/evenements\//);
  await p.goto(`${hub.url}/devis?vue=factures&etat=a_encaisser`);
  await expect(p.getByRole("listitem").filter({ hasText: "Baptême de Liam" })).toContainText(euros("1 675 €"));
});

test("facture en retard : relancer, marquer payée, corriger l'erreur, puis établir un avoir", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/devis?vue=factures&etat=retard`);
  await p.getByRole("button", { name: /^Relancer Mariam/ }).click();
  await expect(p.getByText("Relance envoyée à Mariam.")).toBeVisible();
  await p.getByRole("button", { name: /Anniversaire de Mariam/ }).click();
  const fiche = p.getByRole("dialog", { name: /Solde/ });
  await fiche.getByRole("button", { name: "Marquer payée" }).click();
  await p.getByRole("dialog", { name: "Enregistrer le paiement" }).getByRole("button", { name: "Marquer payée" }).click();
  await expect(fiche.getByText("Payée", { exact: true })).toBeVisible();
  await fiche.getByRole("button", { name: "Autres actions" }).click();
  await p.getByRole("menuitem", { name: "Paiement saisi par erreur" }).click();
  await p.getByRole("button", { name: "Effacer le paiement" }).click();
  await expect(fiche.getByText("En retard", { exact: true })).toBeVisible();

  const file = p.waitForEvent("download");
  await fiche.getByRole("button", { name: "Télécharger le PDF" }).click();
  expect((await file).suggestedFilename()).toMatch(/F-\d{4}-002.*\.pdf$/);

  await fiche.getByRole("button", { name: "Autres actions" }).click();
  await p.getByRole("menuitem", { name: "Établir un avoir" }).click();
  await p.getByRole("button", { name: /Établir l'avoir de/ }).click();
  await expect(p.getByRole("dialog", { name: /Avoir F-\d{4}-/ }).getByText("Rien à rembourser")).toBeVisible();
});

test("créer un autre devis juste après le premier repart d'une page neuve, et revenir en arrière rouvre le brouillon", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/devis/nouveau`);
  await p.getByLabel("Client", { exact: true }).click();
  await p.getByRole("option", { name: /Salma/ }).click();
  await expect(p).toHaveURL(/\/modifier$/);
  await p.getByLabel("Nom de l'événement").fill("Premier essai");
  await saved(p);
  const url = p.url();
  await p.getByRole("button", { name: "Créer", exact: true }).click();
  await p.getByRole("menuitem", { name: "Nouveau devis" }).click();
  await expect(p).toHaveURL(/\/devis\/nouveau$/);
  await expect(p.getByLabel("Nom de l'événement")).toHaveValue("");
  await p.goBack();
  await expect(p).toHaveURL(url);
  await expect(p.getByLabel("Nom de l'événement")).toHaveValue("Premier essai");
});

test("depuis une demande : tout est prérempli, le client est créé, et l'écran ne bouge pas au premier enregistrement", async ({ app: p, hub }) => {
  await p.goto(`${hub.url}/demandes`);
  await p.getByRole("button", { name: /Nadia/ }).first().click();
  await p.getByRole("link", { name: "Préparer le devis" }).click();
  await expect(p.getByText("sera ajouté à vos clients")).toBeVisible();
  await expect(p.getByLabel("Invités")).toHaveValue("40");
  await p.getByRole("button", { name: /Célébration Classic/ }).click();
  await saved(p);
  await expect(p).toHaveURL(/\/modifier$/);
  await expect(p.getByLabel("Client", { exact: true })).toHaveText(/Nadia/);
  // la demande reste sous les yeux : la page n'a pas été rechargée
  await expect(p.getByText("Demande de Nadia")).toBeVisible();
  await p.goto(`${hub.url}/devis?etat=brouillon`);
  await expect(p.getByRole("button", { name: "Baptême de Nadia" })).toBeVisible();
});
