import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ContactFormSchema } from "./schema";

const valid = {
  firstName: "Manon",
  lastName: "Reis",
  email: "manon@example.com",
  phone: "0681246092",
  eventType: "Anniversaire",
  eventDate: "2027-01-17",
  guestCount: "40 à 50",
  reception: "Principalement debout, avec un buffet ou un cocktail",
  services: ["Traiteur", "Décoration"],
  message: "Date impérative.",
  consent: "on",
  website: "",
};

describe("ContactFormSchema (formulaire Espace Events)", () => {
  it("accepte une demande complète", () => {
    const parsed = ContactFormSchema.safeParse(valid);
    assert.equal(parsed.success, true);
  });

  it("accepte une demande sans message, accueil ni prestations", () => {
    const parsed = ContactFormSchema.safeParse({
      ...valid,
      message: undefined,
      reception: undefined,
      services: undefined,
    });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.deepEqual(parsed.data.services, []);
  });

  it("exige le nombre de personnes", () => {
    const parsed = ContactFormSchema.safeParse({ ...valid, guestCount: "" });
    assert.equal(parsed.success, false);
  });

  it("exige une date réelle au format AAAA-MM-JJ", () => {
    assert.equal(ContactFormSchema.safeParse({ ...valid, eventDate: "" }).success, false);
    assert.equal(ContactFormSchema.safeParse({ ...valid, eventDate: "juin 2027" }).success, false);
    assert.equal(ContactFormSchema.safeParse({ ...valid, eventDate: "2027-02-30" }).success, false);
  });

  it("refuse un accueil ou une prestation hors liste", () => {
    assert.equal(ContactFormSchema.safeParse({ ...valid, reception: "Au bord de l'eau" }).success, false);
    assert.equal(ContactFormSchema.safeParse({ ...valid, services: ["Feu d'artifice"] }).success, false);
  });

  it("refuse des prestations en double", () => {
    const parsed = ContactFormSchema.safeParse({ ...valid, services: ["Traiteur", "Traiteur"] });
    assert.equal(parsed.success, false);
  });

  it("refuse un nombre de personnes sur plusieurs lignes", () => {
    assert.equal(ContactFormSchema.safeParse({ ...valid, guestCount: "40\nBcc: x@y.z" }).success, false);
  });
});
