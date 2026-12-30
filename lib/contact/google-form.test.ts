import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ContactFormData } from "./schema";
import {
  buildGoogleFormBody,
  parseGoogleFormConfig,
  pushLeadToGoogleForm,
  type GoogleFormConfig,
} from "./google-form";

const FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdemo/formResponse";
const ENTRIES = {
  name: "entry.1",
  phone: "entry.2",
  email: "entry.3",
  date: "entry.4",
  eventType: "entry.5",
  guestCount: "entry.6",
  reception: "entry.7",
  services: "entry.8",
  note: "entry.9",
};
const config: GoogleFormConfig = { url: FORM_URL, entries: ENTRIES };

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
  message: "Date impérative.",
  consent: true,
};

describe("buildGoogleFormBody", () => {
  it("associe chaque champ à son entry Google", () => {
    const body = buildGoogleFormBody(lead, ENTRIES);
    assert.equal(body.get("entry.1"), "Manon Reis");
    assert.equal(body.get("entry.2"), "0681246092");
    assert.equal(body.get("entry.3"), "manon@example.com");
    assert.equal(body.get("entry.5"), "Anniversaire");
    assert.equal(body.get("entry.6"), "40 à 50");
    assert.equal(body.get("entry.9"), "Date impérative.");
  });

  it("découpe la date en année, mois et jour (question de type date)", () => {
    const body = buildGoogleFormBody(lead, ENTRIES);
    assert.equal(body.get("entry.4_year"), "2027");
    assert.equal(body.get("entry.4_month"), "1");
    assert.equal(body.get("entry.4_day"), "17");
  });

  it("envoie une valeur par prestation cochée", () => {
    const body = buildGoogleFormBody(lead, ENTRIES);
    assert.deepEqual(body.getAll("entry.8"), ["Traiteur", "Décoration"]);
  });

  it("n'envoie rien pour les champs facultatifs vides", () => {
    const body = buildGoogleFormBody(
      { ...lead, phone: "", reception: undefined, services: [], message: "" },
      ENTRIES,
    );
    assert.equal(body.has("entry.7"), false);
    assert.equal(body.has("entry.8"), false);
    assert.equal(body.get("entry.2"), "");
    assert.equal(body.get("entry.9"), "");
  });
});

describe("parseGoogleFormConfig", () => {
  it("renvoie null quand rien n'est configuré", () => {
    assert.equal(parseGoogleFormConfig({}), null);
  });

  it("lit l'URL et les entries", () => {
    const parsed = parseGoogleFormConfig({
      GOOGLE_FORM_URL: FORM_URL,
      GOOGLE_FORM_ENTRIES: JSON.stringify(ENTRIES),
    });
    assert.deepEqual(parsed, config);
  });

  it("refuse une URL qui n'est pas un formulaire Google", () => {
    assert.throws(() =>
      parseGoogleFormConfig({
        GOOGLE_FORM_URL: "https://evil.example.com/forms/d/e/x/formResponse",
        GOOGLE_FORM_ENTRIES: JSON.stringify(ENTRIES),
      }),
    );
  });

  it("refuse des entries incomplètes ou mal formées", () => {
    assert.throws(() =>
      parseGoogleFormConfig({
        GOOGLE_FORM_URL: FORM_URL,
        GOOGLE_FORM_ENTRIES: JSON.stringify({ ...ENTRIES, name: "123" }),
      }),
    );
    assert.throws(() =>
      parseGoogleFormConfig({ GOOGLE_FORM_URL: FORM_URL, GOOGLE_FORM_ENTRIES: "pas du json" }),
    );
  });
});

describe("pushLeadToGoogleForm", () => {
  it("poste le formulaire et renvoie « saved »", async () => {
    let called: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      called = { url, init };
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    const result = await pushLeadToGoogleForm(lead, config, fetchImpl);
    assert.equal(result, "saved");
    assert.equal(called?.url, FORM_URL);
    assert.equal(called?.init.method, "POST");
  });

  it("renvoie « failed » si Google refuse", async () => {
    const fetchImpl = (async () => new Response("no", { status: 400 })) as unknown as typeof fetch;
    assert.equal(await pushLeadToGoogleForm(lead, config, fetchImpl), "failed");
  });

  it("renvoie « failed » sur une redirection (ex. page de connexion Google)", async () => {
    const fetchImpl = (async () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://accounts.google.com/ServiceLogin" },
      })) as unknown as typeof fetch;
    assert.equal(await pushLeadToGoogleForm(lead, config, fetchImpl), "failed");
  });

  it("renvoie « failed » sans lever d'erreur si le réseau tombe", async () => {
    const fetchImpl = (async () => {
      throw new Error("réseau");
    }) as unknown as typeof fetch;
    assert.equal(await pushLeadToGoogleForm(lead, config, fetchImpl), "failed");
  });

  it("renvoie « disabled » sans configuration", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("ok");
    }) as unknown as typeof fetch;
    assert.equal(await pushLeadToGoogleForm(lead, null, fetchImpl), "disabled");
    assert.equal(called, false);
  });
});
