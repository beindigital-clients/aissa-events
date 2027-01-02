import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { DEFAULT_SETTINGS } from "../../shared/defaults";
import { fillClause } from "../../shared/quotes";

export type SettingsDoc = Omit<Doc<"settings">, "_id" | "_creationTime">;

/** Les réglages, ou ceux de départ tant que rien n'a été enregistré. */
export async function settingsOf(ctx: QueryCtx | MutationCtx): Promise<SettingsDoc> {
  const row = await ctx.db.query("settings").first();
  return row ?? { ...DEFAULT_SETTINGS };
}

export const companyOf = (s: SettingsDoc) => ({
  companyName: s.companyName, address: s.address, postalCode: s.postalCode, city: s.city, siret: s.siret, vatNumber: s.vatNumber, legalForm: s.legalForm, email: s.email, phone: s.phone, website: s.website, iban: s.iban, bic: s.bic,
});

/** Les articles du contrat, valeurs remplies : c'est ce texte que le client lit et signe. */
export const filledClauses = (s: SettingsDoc, q: { balanceDays: number; cautionCents: number }): SettingsDoc["clauses"] =>
  s.clauses.map((c) => ({
    ...c,
    body: fillClause(c.body, { balanceDays: q.balanceDays, cautionCents: q.cautionCents, capacity: s.capacity, extraHourCents: s.extraHourCents }),
  }));
