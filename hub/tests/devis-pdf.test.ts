/** Les PDF se fabriquent vraiment, avec les données de démonstration. `PDF_OUT=/tmp/pdf` les garde pour les regarder. */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pdf } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { amendmentChanges } from "../convex/model/engine";
import { avenantData, commandeData, devisData, factureData, type DocumentData, type DocumentKind } from "../src/features/documents/types";
import { documentOf, fileName, prepare } from "../src/features/documents/render";
import { hub } from "./support";

prepare(fileURLToPath(new URL("../public/documents", import.meta.url)));
async function pages<K extends DocumentKind>(kind: K, data: DocumentData[K], as = fileName(kind, data)): Promise<number> {
  const chunks: Buffer[] = [];
  for await (const c of (await pdf(documentOf(kind, data)).toBuffer()) as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  const file = Buffer.concat(chunks);
  expect(file.subarray(0, 5).toString()).toBe("%PDF-");
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(`${process.env.PDF_OUT}/${as.replaceAll(" ", "_")}`, file);
  }
  return (file.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;
}

describe("documents PDF", () => {
  it("devis, factures, avoir, modification et commande", async () => {
    const { t, me } = await hub();
    const db = await t.run(async (ctx) => ({ quotes: await ctx.db.query("quotes").collect(), invoices: await ctx.db.query("invoices").collect(), amendments: await ctx.db.query("amendments").collect(), orders: await ctx.db.query("orders").collect(), clients: await ctx.db.query("clients").collect(), vendors: await ctx.db.query("vendors").collect(), events: await ctx.db.query("events").collect() }));
    const clientOf = (id: string) => db.clients.find((c) => c._id === id);
    const sent = db.quotes.find((q) => q.status === "envoye")!;
    expect(await pages("devis", devisData(sent, clientOf(sent.clientId)))).toBeGreaterThan(0);
    const signed = db.quotes.find((q) => q.eventName.startsWith("Afterwork"))!;
    await pages("devis", devisData(signed, clientOf(signed.clientId)));
    // un devis long, des textes longs, un nom à diacritiques, sans TVA
    const clause = { title: "Conditions particulières", body: "Le client s'engage à respecter les horaires, le voisinage et le matériel mis à disposition. ".repeat(12) };
    const long = { ...devisData(sent, { ...clientOf(sent.clientId)!, name: "Şükrü Yıldız et Łucja Dvořák-Œuvrard", address: "12 bis, allée des Très-Longues-Rues, bâtiment C, appartement 204\n77184 Émerainville" }), number: "D-2027-999", vat: { mode: "franchise" as const, rateBp: 2000 }, clauses: [...sent.clauses, ...Array.from({ length: 14 }, () => clause)], lines: Array.from({ length: 34 }, (_, i) => ({ name: `Prestation numéro ${i + 1}`, description: i % 4 ? undefined : "Une description assez longue pour passer à la ligne, avec des détails utiles au client sur ce qui est compris.", unit: "pièce", qty: i + 0.5, priceCents: 123456 })) };
    expect(await pages("devis", long)).toBeGreaterThan(3);

    const solde = db.invoices.find((i) => i.kind === "solde" && i.status === "prevue" && i.quoteId === signed._id)!;
    await me.mutation(api.invoices.issue, { id: solde._id, send: false });
    const { value: creditId } = await me.mutation(api.invoices.credit, { id: solde._id, cents: 12345, reason: "geste commercial", redo: false });
    for (const id of [db.invoices.find((i) => i.kind === "acompte")!._id, solde._id, creditId]) {
      const r = (await me.query(api.invoices.get, { id }))!;
      expect(await pages("facture", factureData(r.invoice, { company: r.company, client: r.client, quoteNumber: r.quote?.number, event: r.event!, ref: r.ref }))).toBeLessThan(3);
    }
    const a = db.amendments[0];
    const q = db.quotes.find((x) => x._id === a.quoteId)!;
    await pages("avenant", avenantData({ ...a, signature: { name: "Salma", at: Date.now(), way: "en_ligne", hash: "a".repeat(64) } }, q, clientOf(q.clientId), amendmentChanges(a)));
    const o = db.orders[1];
    await pages("commande", commandeData(o, db.vendors.find((x) => x._id === o.vendorId)!, q.company, db.events.find((e) => e._id === o.eventId)));
  }, 60_000);
});
