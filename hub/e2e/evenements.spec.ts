import { addDays, addMonths, longDay, monthOf, today } from "../shared/dates";
import { expect, test } from "./support";
import type { Page } from "@playwright/test";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const openDossier = async (app: Page, origin: string, name: string, view = "planning") => {
  await app.goto(`${origin}/evenements?vue=${view}`);
  await app.getByRole("link", { name }).first().click();
  await expect(app.getByRole("heading", { level: 1, name })).toBeVisible();
};

test("le calendrier : clavier, visite créée puis déplacée puis annulée, date bloquée", async ({ app, hub }) => {
  const next = addMonths(monthOf(today()), 1);
  await app.goto(`${hub.url}/evenements?mois=${next}`);
  const day = (d: string) => app.getByRole("button", { name: longDay(d), exact: true });
  await day(`${next}-01`).focus();
  await app.keyboard.press("ArrowDown");
  await app.keyboard.press("ArrowRight");
  await expect(day(`${next}-09`)).toBeFocused();
  await app.keyboard.press("Enter");
  await app.getByRole("link", { name: "Prévoir une visite" }).or(app.getByRole("button", { name: "Prévoir une visite" })).click();
  await app.getByLabel("Nom de la personne").fill("Essai Dupont");
  await app.getByRole("button", { name: "Prévoir la visite" }).click();
  await expect(app.getByText(/^Visite prévue/)).toBeVisible();
  await app.getByRole("link", { name: /Essai Dupont/ }).or(app.getByRole("button", { name: /Essai Dupont/ })).click();
  await app.getByLabel("Jour", { exact: true }).fill(`${next}-10`);
  await app.getByRole("button", { name: "Enregistrer" }).click();
  await expect(app.getByText(/^Visite déplacée/)).toBeVisible();
  await app.goto(`${hub.url}/evenements?mois=${next}&nouveau=blocage&jour=${next}-22`);
  await app.getByLabel("Dernier jour").fill(`${next}-23`);
  await app.getByLabel("Motif").fill("Travaux");
  await app.getByRole("button", { name: "Bloquer 2 jours" }).click();
  await expect(app.getByText("2 jours bloqués.")).toBeVisible();
  await app.getByRole("link", { name: /Travaux/ }).or(app.getByRole("button", { name: /Travaux/ })).first().click();
  await app.getByRole("button", { name: "Débloquer les 2 jours" }).click();
  await expect(app.getByText("Travaux")).toHaveCount(0);
  await app.getByRole("link", { name: /Essai Dupont/ }).or(app.getByRole("button", { name: /Essai Dupont/ })).click();
  await app.getByRole("button", { name: "Annuler la visite" }).click();
  await expect(app.getByText("Visite annulée.")).toBeVisible();
});

test("au téléphone : état des lieux avec photo, problème, signature, puis caution retenue", async ({ app, hub }) => {
  await app.setViewportSize({ width: 390, height: 844 });
  await openDossier(app, hub.url, "Anniversaire de Mariam");
  await app.goto(`${app.url().split("?")[0]}?onglet=lieu`);
  await app.getByRole("button", { name: "Enregistrer la réception" }).click();
  await app.getByRole("button", { name: "Enregistrer la caution" }).click();
  await expect(app.getByText(/^Caution de .* enregistrée/)).toBeVisible();

  await app.getByRole("button", { name: "Tout est conforme" }).click();
  await app.getByRole("button", { name: "Faire signer" }).click();
  const pad = app.getByRole("img", { name: /Zone de signature/ });
  const box = (await pad.boundingBox())!;
  await app.mouse.move(box.x + 40, box.y + 50);
  await app.mouse.down();
  await app.mouse.move(box.x + 180, box.y + 80, { steps: 6 });
  await app.mouse.up();
  await app.getByRole("button", { name: "Signer", exact: true }).click();
  await expect(app.getByText("Signé par Mariam").first()).toBeVisible();

  await app.getByRole("radio", { name: "Sortie" }).or(app.getByRole("button", { name: "Sortie" })).click();
  const room = app.getByRole("listitem").filter({ has: app.getByRole("heading", { name: "Verrière" }) });
  await room.getByRole("button", { name: "Problème" }).click();
  await room.getByLabel("Ce que vous constatez").fill("Un carreau fendu");
  await room.getByLabel("Coût estimé").fill("80");
  await room.locator("input[type=file]").setInputFiles({ name: "verriere.png", mimeType: "image/png", buffer: PNG });
  await expect(room.getByRole("button", { name: /Agrandir/ })).toBeVisible();
  await app.getByRole("button", { name: "Le reste est conforme" }).click();
  await expect(app.getByText(/1 problème, 80/)).toBeVisible();
  await app.reload();
  await app.getByRole("radio", { name: "Sortie" }).or(app.getByRole("button", { name: "Sortie" })).click();
  await expect(room.getByLabel("Ce que vous constatez")).toHaveValue("Un carreau fendu");
  await app.getByRole("button", { name: "Faire signer" }).click();
  await app.getByRole("button", { name: "Signer", exact: true }).click();
  await expect(app.getByText("Signé par Mariam").first()).toBeVisible();

  await app.getByRole("button", { name: "Rendre la caution" }).click();
  await expect(app.getByLabel("À retenir")).toHaveValue("80");
  await expect(app.getByLabel("Raison de la retenue")).toHaveValue("Verrière : Un carreau fendu");
  await app.getByRole("button", { name: /^Rendre \d/ }).click();
  await expect(app.getByText("Rendue", { exact: true }).first()).toBeVisible();
});

test("le suivi : étape ajoutée et cochée, solde payé, assurance demandée, modification acceptée", async ({ app, hub }) => {
  await openDossier(app, hub.url, "Anniversaire de Mariam");
  await app.getByRole("button", { name: "Ajouter une étape" }).click();
  await app.getByRole("dialog").getByRole("textbox").first().fill("Appeler le fleuriste");
  await app.getByRole("button", { name: "Ajouter", exact: true }).click();
  const box = app.getByRole("checkbox", { name: /Appeler le fleuriste/ });
  await box.click();
  await expect(box).toBeChecked();
  await app.getByRole("tab", { name: "Finances" }).click();
  await app.getByRole("button", { name: "Marquer payée" }).first().click();
  await app.getByRole("dialog").getByRole("button", { name: "Marquer payée" }).click();
  await expect(app.getByText("Tout est payé")).toBeVisible();
  await app.goBack();
  await expect(app.getByRole("tab", { name: "Suivi" })).toHaveAttribute("aria-selected", "true");
  await expect(app.getByText("Solde en retard")).toHaveCount(0);

  await openDossier(app, hub.url, "Henné de Salma");
  await app.getByRole("button", { name: "Demander", exact: true }).click();
  await app.getByRole("tab", { name: "Prestations" }).click();
  await app.getByRole("button", { name: "Le client a donné son accord" }).click();
  await app.getByRole("button", { name: "Enregistrer l'accord" }).click();
  await expect(app.getByText("Modification en attente d'accord")).toHaveCount(0);
  await expect(app.getByText("DJ professionnel")).toBeVisible();
  // un message part après quelques secondes, le temps de pouvoir l'annuler
  await expect.poll(async () => (await hub.mails()).some((m) => m.subject === "Votre attestation d'assurance"), { timeout: 30_000 }).toBe(true);
});

test("après l'événement : dépense avec justificatif, caution rendue, bilan conclu", async ({ app, hub }) => {
  await openDossier(app, hub.url, "Anniversaire d'Idriss", "termines");
  await app.getByRole("tab", { name: "Finances" }).click();
  await app.getByRole("button", { name: "Ajouter une dépense" }).click();
  await app.getByLabel("Dépense", { exact: true }).fill("Bougies");
  await app.getByLabel("Montant hors taxes").fill("12,50");
  await app.getByRole("dialog").locator("input[type=file]").setInputFiles({ name: "ticket.png", mimeType: "image/png", buffer: PNG });
  await app.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(app.getByRole("link", { name: "Justificatif" }).last()).toBeVisible();
  await app.getByRole("button", { name: "Rendre la caution" }).click();
  await app.getByRole("dialog").getByRole("button", { name: /^Rendre \d/ }).click();
  await app.getByLabel("À retenir pour la prochaine fois").fill("Compter les chaises avant");
  await app.getByRole("button", { name: "Conclure le bilan" }).click();
  await expect(app.getByText(/^Conclu le/)).toBeVisible();
  await expect(app.getByRole("button", { name: "Ajouter une dépense" })).toHaveCount(0);
});

test("le jour J se réordonne et s'imprime seul ; l'annulation explique ses effets", async ({ app, hub }) => {
  await openDossier(app, hub.url, "Henné de Salma");
  await app.getByRole("tab", { name: "Jour J" }).click();
  await app.getByRole("button", { name: "Ajouter", exact: true }).click();
  await app.getByLabel("Heure").fill("23:15");
  await app.getByLabel("Ce qui se passe").fill("Surprise des cousines");
  await app.getByRole("dialog").getByRole("button", { name: "Ajouter", exact: true }).click();
  const steps = app.locator("#contenu ol > li").filter({ has: app.getByRole("button", { name: /^(Modifier|Monter) : / }) });
  await expect(steps.nth(7)).toContainText("Surprise des cousines");
  await app.getByRole("button", { name: "Changer l'ordre" }).click();
  await app.getByRole("button", { name: "Monter : Surprise des cousines" }).click();
  await expect(steps.nth(6)).toContainText("Surprise des cousines");
  await app.emulateMedia({ media: "print" });
  await expect(app.locator(".feuille-route")).toBeVisible();
  await expect(app.locator("#contenu")).toBeHidden();
  await app.emulateMedia({ media: "screen" });

  await app.getByRole("button", { name: "Autres actions" }).click();
  await app.getByRole("menuitem", { name: "Annuler l'événement" }).click();
  await expect(app.getByText(/redevient libre/)).toBeVisible();
  await app.getByRole("button", { name: "Annuler l'événement" }).click();
  await expect(app.getByText(/^Événement annulé le/)).toBeVisible();
  await app.goto(`${hub.url}/evenements/inconnu-${addDays(today(), 1)}`);
  await expect(app.getByText("Ce dossier n'existe plus")).toBeVisible();
});
