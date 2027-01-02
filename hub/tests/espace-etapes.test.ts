import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import type { SignedView } from "../convex/portal";
import { addDays, dayInParis } from "../shared/dates";
import { announced, countdown, hour, ibanText, includesText, payLabel, progress, steps, toPay, whenText } from "../src/features/portal/model";
import { hub } from "./support";

const today = dayInParis(Date.now());
const { t } = await hub();
const view = async (name: string): Promise<SignedView> => {
  const token = await t.run(async (ctx) => (await ctx.db.query("quotes").collect()).find((q) => q.eventName.includes(name))!.token);
  return structuredClone(await t.query(api.portal.view, { token })) as SignedView;
};
const done = (v: SignedView) => progress(v, today).filter((s) => s.done).map((s) => s.label);

describe("ce qui attend le client", () => {
  it("une seule chose d'abord, la plus pressée", async () => {
    expect(steps(await view("Salma"), today)[0]).toBe("modification");
    expect(steps(await view("Mariam"), today)[0]).toBe("payer");
    expect(steps(await view("Afterwork"), today)).toEqual(["invites"]);
    expect(steps(await view("Idriss"), today)).toEqual(["sortie"]);
  });
  it("après l'événement, il ne reste que le solde et l'état des lieux", async () => {
    const v = await view("Mariam");
    v.event.date = addDays(today, -1);
    v.event.choices = { guests: undefined, guestsConfirmed: false, style: undefined, note: undefined };
    expect(steps(v, today)).toEqual(["payer"]);
    expect(done(v)).toContain("Jour J");
  });
  it("un événement annulé ne demande plus rien", async () => {
    const v = await view("Mariam");
    v.event.status = "annule";
    expect(steps(v, today)).toEqual([]);
  });
  it("la facture la plus ancienne passe en premier, une facture soldée par un avoir ne se réclame pas", async () => {
    const v = await view("Mariam");
    const [a] = v.invoices.filter((i) => i.owedCents > 0);
    v.invoices.push({ ...a, number: "F-TARD", dueOn: addDays(a.dueOn, 9) });
    expect(toPay(v)?.number).toBe(a.number);
    for (const i of v.invoices) i.owedCents = 0;
    expect(toPay(v)).toBeUndefined();
  });
  it("un autre nombre d'invités est annoncé, le même est confirmé", async () => {
    expect(announced(await view("Liam"))).toBe(46);
    expect(announced(await view("Afterwork"))).toBeUndefined();
  });
  it("avant la signature, aucune étape n'est terminée", async () => expect(progress(await view("Inès"), today).some((s) => s.done)).toBe(false));
});

describe("les mots affichés", () => {
  it("dit l'état d'une facture", async () => {
    const i = (await view("Mariam")).invoices[0];
    const as = (x: Partial<typeof i>) => payLabel({ ...i, ...x }, today)?.label;
    expect([as({ status: "payee" }), as({ status: "emise", dueOn: today }), as({ status: "emise", dueOn: addDays(today, -1) }), as({ status: "prevue" }), as({ kind: "avoir", status: "payee" })]).toEqual(["Payé", "À régler", "En retard", undefined, "Réglé"]);
  });
  it("écrit les heures, les jours et l'IBAN", () => {
    expect([hour("14:00"), hour("14:30")]).toEqual(["14\u00a0h", "14\u00a0h\u00a030"]);
    expect(whenText({ date: "2027-06-12" })).toBe("Samedi 12 juin 2027");
    expect([0, 1, 9, -1].map((n) => countdown(addDays(today, n), today))).toEqual(["C'est aujourd'hui", "C'est demain", "Dans 9 jours", ""]);
    expect(ibanText("FR76 30001007 9412")).toBe("FR76 3000 1007 9412");
  });
  it("détaille une formule sans deviner de pluriel ni abîmer un sigle", () => {
    const line = { name: "Pack", unit: "forfait", qty: 1, priceCents: 0, includes: [{ name: "Chaise Napoléon", qty: 50 }, { name: "DJ professionnel", qty: 1 }] } as never;
    expect(includesText(line)).toBe("50 × chaise Napoléon, DJ professionnel");
  });
});
