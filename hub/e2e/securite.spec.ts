import type { Browser, Page } from "@playwright/test";
import { expect, test, type Hub } from "./support";

/** Une vraie invitation, de bout en bout : Aïssa invite Nora, qui ouvre son lien dans un autre navigateur. */
async function invite(app: Page, hub: Hub, browser: Browser, size: { width: number; height: number }): Promise<{ page: Page; errors: string[] }> {
  await app.goto(`${hub.url}/reglages?section=acces`);
  await app.getByRole("button", { name: "Inviter", exact: true }).click();
  const panel = app.getByRole("dialog");
  await panel.getByLabel("Son nom").fill("Nora");
  await panel.getByLabel("Son adresse e-mail").fill("nora@example.com");
  await panel.getByRole("button", { name: "Créer l'invitation" }).click();
  await expect.poll(async () => (await hub.mails()).length).toBe(1);
  const link = /http\S+mot-de-passe#\S+/.exec((await hub.mails())[0].text)?.[0] ?? "";
  const page = await (await browser.newContext({ viewport: size })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(link);
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-bon-secret-27");
  await page.getByRole("button", { name: "Créer mon accès" }).click();
  await expect(page.locator("#contenu")).toBeVisible();
  return { page, errors };
}

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }])
  test(`l'équipe travaille sans voir les finances, en ${size.width} px`, async ({ app, hub, browser }) => {
    const { page, errors } = await invite(app, hub, browser, size);
    const main = page.locator("#contenu");
    const shot = (name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${size.width}-${name}.png`, fullPage: true }) : undefined);
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await expect(main.getByText("Devis en attente")).toBeVisible();
    await expect(main.getByText(/Marge|Encaissé|À encaisser/)).toHaveCount(0);
    await shot("accueil");
    await fits();

    if (size.width < 768) await page.getByRole("button", { name: "Ouvrir le menu" }).click();
    await expect(page.getByRole("link", { name: "Achats" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Finances" })).toHaveCount(0);

    await page.goto(`${hub.url}/finances`);
    await expect(main.getByText("Réservé à l'administration")).toBeVisible();
    await shot("finances");
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder("Un client, un événement").fill("finance");
    await expect(page.getByText("Aucun résultat.")).toBeVisible();

    await page.goto(`${hub.url}/evenements?vue=termines`);
    const done = main.getByRole("region", { name: "Événements terminés" }).getByRole("link").first();
    await expect(done).toBeVisible();
    await expect(main.getByText(/Marge/)).toHaveCount(0);
    await shot("termines");
    await page.goto(`${hub.url}${await done.getAttribute("href")}?onglet=finances`);
    await expect(main.getByRole("heading", { name: "Factures du client" })).toBeVisible();
    await expect(main.getByText(/marge|bilan|dépense/i)).toHaveCount(0);
    await shot("dossier");
    await fits();

    await page.goto(`${hub.url}/catalogue`);
    await expect(main.getByText("Prix de vente TTC et coût HT de chaque prestation.")).toBeVisible();
    await expect(main.getByText(/marge|Renseigner les coûts/i)).toHaveCount(0);
    await shot("catalogue");
    await fits();
    await main.getByRole("list").getByRole("button").first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Modifier" }).click();
    await expect(page.getByLabel("Prix de vente TTC")).toBeVisible();
    await expect(page.getByLabel("Coût HT")).toHaveCount(0);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Prestation modifiée.")).toBeVisible();

    await page.goto(`${hub.url}/reglages?section=acces`);
    await expect(main.getByText("Réservé à l'administration")).toBeVisible();
    expect(errors).toEqual([]);
  });
