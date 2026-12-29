import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildLeadEmailHtml, buildLeadEmailText } from "./email-template";
import type { ContactFormData } from "./schema";

const lead: ContactFormData = {
  firstName: "Manon",
  lastName: "Reis",
  email: "manon@example.com",
  phone: "0681246092",
  eventType: "Anniversaire",
  eventDate: "2027-01-17",
  guestCount: "40 à 50",
  reception: "Principalement debout, avec un buffet ou un cocktail",
  services: ["Traiteur", "Décoration"],
  message: "Date <impérative>.",
  consent: true,
};
const SHEET_URL = "https://docs.google.com/spreadsheets/d/abc/edit";

describe("e-mail de nouvelle demande", () => {
  it("affiche les nouveaux champs du formulaire", () => {
    const text = buildLeadEmailText(lead, { status: "disabled" });
    assert.match(text, /40 à 50/);
    assert.match(text, /17\/01\/2027/);
    assert.match(text, /Traiteur, Décoration/);
    assert.match(text, /Principalement debout/);
  });

  it("annonce l'enregistrement dans le Sheet, lien compris", () => {
    const text = buildLeadEmailText(lead, { status: "saved", sheetUrl: SHEET_URL });
    assert.match(text, /enregistrée dans votre fichier Google Sheet/);
    assert.match(text, new RegExp(SHEET_URL));
    const html = buildLeadEmailHtml(lead, { status: "saved", sheetUrl: SHEET_URL });
    assert.match(html, /enregistrée dans votre fichier Google Sheet/);
    assert.match(html, new RegExp(SHEET_URL));
  });

  it("prévient quand l'enregistrement a échoué", () => {
    const text = buildLeadEmailText(lead, { status: "failed", sheetUrl: SHEET_URL });
    assert.match(text, /n'a pas pu être enregistrée/);
    assert.match(text, /recopier à la main/);
  });

  it("ne parle pas du Sheet quand il n'est pas configuré", () => {
    const text = buildLeadEmailText(lead, { status: "disabled" });
    assert.doesNotMatch(text, /Google Sheet/);
  });

  it("échappe le HTML saisi par le visiteur", () => {
    const html = buildLeadEmailHtml(lead, { status: "disabled" });
    assert.match(html, /Date &lt;impérative&gt;\./);
    assert.doesNotMatch(html, /<impérative>/);
  });

  it("omet le bloc message quand il est vide", () => {
    const text = buildLeadEmailText({ ...lead, message: "" }, { status: "disabled" });
    assert.doesNotMatch(text, /MESSAGE/);
  });
});
