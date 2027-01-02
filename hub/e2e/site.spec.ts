import type { Page } from "@playwright/test";
import { expect, signIn, test, type Hub } from "./support";

const origin = (hub: Hub) => hub.url.replace(/^http:\/\/e(\d+)\..*/, "http://127.0.0.1:$1");
/** Une modification faite ailleurs, par exemple dans le Studio de Sanity. */
const elsewhere = (hub: Hub, mutations: unknown[]) => fetch(`${origin(hub)}/__sanity/v1/data/mutate/essai`, { method: "POST", headers: { Authorization: "Bearer essai" }, body: JSON.stringify({ mutations }) });
const online = async (hub: Hub, path: string) => (await (await fetch(`${origin(hub)}/__site${path}`)).text()).split("<").map((part) => part.slice(part.indexOf(">") + 1)).join("").replace(/&#x27;/g, "'");
const edit = async (app: Page, part: string) => {
  await app.getByRole("button", { name: `Modifier : ${part}`, exact: true }).click();
  return app.getByRole("dialog");
};
const publish = async (app: Page) => {
  await app.getByRole("button", { name: "Relire et mettre en ligne" }).click();
  await app.getByRole("button", { name: /^Mettre en ligne \(/ }).click();
  await app.getByRole("alertdialog").getByRole("button", { name: "Mettre en ligne" }).click();
};

test("changer le titre et la photo de l'accueil, relire, mettre en ligne, puis revenir en arrière", async ({ app, hub }) => {
  await app.goto(`${hub.url}/site`);
  const form = await edit(app, "Haut de la page");
  const title = form.getByRole("textbox", { name: "Titre en haut de la page" });
  await title.click();
  await app.keyboard.press("Control+A");
  await app.keyboard.type("Vos plus belles fêtes");
  await app.keyboard.press("Shift+Control+ArrowLeft");
  await form.getByRole("button", { name: "Mettre en italique" }).click();
  await form.locator('input[type="file"]').first().setInputFiles({ name: "salle.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAICAIAAABPmPnhAAAAEUlEQVR4nGNgYPiPB41KAxEAT8JPsSw0sc0AAAAASUVORK5CYII=", "base64") });
  await expect(form.getByLabel("Description de la photo")).toHaveValue("");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form.getByText(/décrivez la photo/)).toBeVisible();
  await form.getByLabel("Description de la photo").fill("L'Espace Events décoré");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(app.getByRole("status").filter({ hasText: "2 modifications à mettre en ligne" })).toBeVisible();
  expect(await online(hub, "/")).not.toContain("belles fêtes");

  await publish(app);
  await expect(app.getByText("Le site est à jour. Les visiteurs voient déjà le nouveau contenu.")).toBeVisible();
  expect(await online(hub, "/")).toContain("Vos plus belles fêtes");
  await expect(app.getByRole("link", { name: "Voir la page" })).toHaveAttribute("href", /\/__site\/$/);
  await app.getByRole("button", { name: "Fermer" }).first().click();

  await app.getByRole("link", { name: "Historique" }).click();
  await app.getByRole("button", { name: "Remettre comme avant" }).click();
  await expect(app.getByRole("dialog", { name: "À mettre en ligne" })).toBeVisible();
  await app.getByRole("button", { name: /^Mettre en ligne \(/ }).click();
  await app.getByRole("alertdialog").getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(app.getByText("2 modifications en ligne")).toBeVisible();
  expect(await online(hub, "/")).toContain("Vos événements à votre image.");
});

test("ajouter un avis, changer l'ordre, retirer un avis et changer d'avis", async ({ app, hub }) => {
  await app.goto(`${hub.url}/site/avis`);
  await app.getByRole("button", { name: "Ajouter un avis" }).click();
  const form = app.getByRole("dialog");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form.getByText("Remplissez « Nom de la personne ».")).toBeVisible();
  await form.getByLabel("Nom de la personne").fill("Nadia & Karim");
  await form.getByLabel("Son avis").fill("Une soirée parfaite, du premier appel au dernier rangement.");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form).toBeHidden();
  await app.getByRole("button", { name: "Monter : Nadia & Karim" }).click();
  await expect(app.getByText("2 modifications à mettre en ligne")).toBeVisible();
  await expect(app.getByRole("button", { name: /^Modifier : / }).nth(1)).toHaveAccessibleName("Modifier : Nadia & Karim");

  await app.getByRole("button", { name: "Modifier : Hamlaoui Lilia" }).click();
  await app.getByRole("button", { name: "Retirer du site" }).click();
  await expect(app.getByText("Sera retiré")).toBeVisible();
  await app.getByRole("button", { name: "Garder" }).click();
  await expect(app.getByText("Sera retiré")).toBeHidden();
  await app.getByRole("button", { name: "Modifier : Alessiane & Fahmi" }).click();
  await app.getByRole("button", { name: "Retirer du site" }).click();
  await publish(app);
  await expect(app.getByRole("link", { name: "Voir la page" })).toBeVisible();
  await app.getByRole("button", { name: "Fermer" }).first().click();
  await expect(app.getByText("Alessiane & Fahmi")).toBeHidden();
  await expect(app.getByRole("button", { name: "Modifier : Nadia & Karim" })).toBeVisible();
});

test("modifier un article garde la photo, le lien et la liste ; un abandon ne change rien", async ({ app, hub }) => {
  await app.goto(`${hub.url}/site/blog?fiche=post-essai-1`);
  const form = app.getByRole("dialog");
  const body = form.getByRole("textbox", { name: "Texte de l'article" });
  await body.getByText("La date décide").click();
  await app.keyboard.press("End");
  await app.keyboard.type(" Prenez votre temps.");
  await app.keyboard.press("Enter");
  await app.keyboard.type("Un nouveau titre");
  await form.getByRole("button", { name: "Grand titre" }).click();
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await publish(app);
  await expect(app.getByText("1 modification en ligne")).toBeVisible();
  const docs = (await (await fetch(`${origin(hub)}/__sanity/v1/data/query/essai`, { method: "POST", headers: { Authorization: "Bearer essai" }, body: JSON.stringify({ query: "*[_type in $types]", params: { types: ["post"] } }) })).json()) as { result: { _id: string; body: { _key: string; _type: string; style?: string; markDefs?: unknown[]; listItem?: string; children?: { text: string }[] }[] }[] };
  const blocks = docs.result.find((d) => d._id === "post-essai-1")!.body;
  expect(blocks.map((b) => [b._type, b.style, b.listItem])).toEqual([["block", "normal", undefined], ["block", "h2", undefined], ["block", "h2", undefined], ["block", "normal", undefined], ["imageWithAlt", undefined, undefined], ["block", "normal", "bullet"], ["block", "normal", "bullet"]]);
  expect(blocks[0].children![0].text).toContain("Prenez votre temps.");
  expect(blocks[1].children![0].text).toBe("Un nouveau titre");
  expect(blocks[3].markDefs).toHaveLength(1);

  await app.goto(`${hub.url}/site/blog?fiche=post-essai-2`);
  await app.getByLabel("Résumé").fill("Un autre résumé, assez long pour convenir à la liste des articles du blog.");
  await app.keyboard.press("Escape");
  await app.getByRole("button", { name: "Quitter" }).click();
  await expect(app.getByText("à mettre en ligne")).toBeHidden();
});

test("un texte changé ailleurs n'est jamais écrasé", async ({ app, hub }) => {
  await app.goto(`${hub.url}/site/mariages`);
  const form = await edit(app, "Haut de la page");
  await form.getByLabel("Texte sous le titre").fill("Ma version du texte.");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form).toBeHidden();
  await elsewhere(hub, [{ patch: { id: "mariagePage", set: { "hero.subtitle": "Version écrite dans le Studio." } } }]);
  await app.getByRole("button", { name: "Relire et mettre en ligne" }).click();
  await expect(app.getByText("Le site a changé entre-temps")).toBeVisible();
  await expect(app.getByRole("button", { name: /^Mettre en ligne/ })).toBeDisabled();
  await expect(app.getByText("Version écrite dans le Studio.")).toBeVisible();
  await app.getByRole("button", { name: "Garder ma version" }).click();
  await app.getByRole("button", { name: /^Mettre en ligne \(/ }).click();
  await app.getByRole("alertdialog").getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(app.getByText("1 modification en ligne")).toBeVisible();
  expect(await online(hub, "/mariage")).toContain("Ma version du texte.");
});

test("sans lien avec le site, l'écran dit quoi faire ; une page vide montre les textes d'origine", async ({ hub, page }) => {
  const mode = (m: string) => fetch(`${origin(hub)}/__sanity/__mode`, { method: "POST", body: JSON.stringify({ mode: m }) });
  await signIn(page, hub);
  await mode("absent");
  await page.goto(`${hub.url}/site`);
  await expect(page.getByText("Votre site n'est pas encore relié au hub")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copier la marche à suivre" })).toBeVisible();
  await mode("panne");
  await page.reload();
  await expect(page.getByText("Le contenu du site n'a pas pu être lu")).toBeVisible();
  await mode("ok");
  await elsewhere(hub, [{ delete: { id: "mariagePage" } }]);
  await page.getByRole("button", { name: "Réessayer" }).click();
  await page.getByRole("link", { name: "Mariages" }).click();
  await expect(page.getByText("Le plus beau jour")).toBeVisible();
});
