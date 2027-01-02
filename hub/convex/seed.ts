/**
 * Données de démonstration, toutes fictives, calées sur la date du jour. Fonction interne : elle ne s'appelle pas depuis un navigateur.
 * Elle refuse de s'exécuter si le hub contient déjà un compte.
 */
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";

import { freezeLines } from "../shared/catalog";
import { addDays, dayInParis, weekday, type Day } from "../shared/dates";
import { PRO_TYPES, ROOMS } from "../shared/labels";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import { hashSecret, newSecretToken } from "./lib/authCore";
import { CATALOGUE_2026, DEMO_STOCK, DEMO_VENDORS } from "./model/catalogue2026";
import { catalogMap, log, nextNumber } from "./model/core";
import { ensureOption, payInvoice, quoteTotal, signQuote } from "./model/engine";
import { companyOf, filledClauses } from "./model/settings";

export const DEMO_EMAIL = "aissa@example.com";
export const DEMO_PASSWORD = "essai-hub-2027";
const at = (day: Day, hour = 10): number => Date.parse(`${day}T${String(hour).padStart(2, "0")}:12:00Z`);

export const demo = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    if (await ctx.db.query("users").first()) throw new Error("Le hub contient déjà des données.");
    const today = dayInParis(Date.now());
    /** Le prochain jour de semaine voulu, à partir de `today + n`. */
    const next = (n: number, dow: number): Day => {
      let d = addDays(today, n);
      while (weekday(d) !== dow) d = addDays(d, 1);
      return d;
    };

    const userId = await ctx.db.insert("users", { name: "Aïssa", email: DEMO_EMAIL, role: "admin" });
    await ctx.db.insert("credentials", { userId, email: DEMO_EMAIL, ...(await hashSecret(DEMO_PASSWORD)) });
    await ctx.db.insert("settings", { ...DEFAULT_SETTINGS, contractReviewedAt: Date.now(), guideHiddenAt: Date.now(), address: "1 rue de l'Exemple", email: "contact@example.com", phone: "01 99 00 12 34", siret: "000 000 000 00000", vatNumber: "FR00 000000000", iban: "FR00 0000 0000 0000 0000 0000 000", bic: "EXEMPFR1", fixedCosts: [{ label: "Loyer du lieu", monthlyCents: 65_000 }, { label: "Assurance", monthlyCents: 7_800 }, { label: "Énergie", monthlyCents: 14_500 }, { label: "Logiciels et téléphone", monthlyCents: 6_200 }] });

    // ------------------------------------------------ prestataires, stock, catalogue
    const vendors: Record<string, Id<"vendors">> = {};
    for (const v of DEMO_VENDORS) {
      const { key, contract, insuranceOk, ...rest } = v;
      vendors[key] = await ctx.db.insert("vendors", { ...rest, notes: rest.notes || undefined, email: `${key}@example.com` });
      await ctx.db.insert("vendorDocs", { vendorId: vendors[key], kind: "assurance", expiresOn: addDays(today, insuranceOk ? 300 : 11) });
      await ctx.db.insert("vendorDocs", { vendorId: vendors[key], kind: "kbis" });
      if (contract) await ctx.db.insert("vendorDocs", { vendorId: vendors[key], kind: "contrat" });
    }
    const items: Record<string, Id<"catalogItems">> = {};
    const pending = [...CATALOGUE_2026].sort((a, b) => Number(!!a.components) - Number(!!b.components));
    for (const i of pending) {
      let stockItemId: Id<"stockItems"> | undefined;
      if (i.source === "stock") {
        const [owned, broken, place] = DEMO_STOCK[i.key] ?? [1, 0, "Réserve A"];
        stockItemId = await ctx.db.insert("stockItems", { name: i.name, category: i.category, owned, broken, place, rentVendorId: vendors.loueur, rentCents: Math.max(20, Math.round(i.priceCents * 0.45)) });
      }
      items[i.key] = await ctx.db.insert("catalogItems", {
        name: i.name, category: i.category, description: i.description, unit: i.unit, priceCents: i.priceCents, costCents: i.demoCostCents, source: i.source, vendorId: i.demoVendor ? vendors[i.demoVendor] : undefined, stockItemId,
        components: i.components?.map(([k, qty]) => ({ itemId: items[k], qty })), internal: i.internal, order: CATALOGUE_2026.indexOf(i),
      });
    }
    const catalog = await catalogMap(ctx);
    const lines = (...rows: [string, number][]): Doc<"quotes">["lines"] =>
      freezeLines(rows.map(([k, qty], n) => {
        const it = CATALOGUE_2026.find((x) => x.key === k)!;
        return { key: `l${n}`, itemId: items[k], name: it.name, description: it.description, unit: it.unit, qty, priceCents: it.priceCents };
      }), catalog);

    // ------------------------------------------------ clients et devis
    const settings = (await ctx.db.query("settings").first())!;
    const client = (name: string, kind: "particulier" | "entreprise", phone: string) => ctx.db.insert("clients", { name, kind, phone, email: `${name.normalize("NFD").replace(/[^a-zA-Z]/g, "").toLowerCase()}@example.com`, address: "2 avenue de l'Exemple, 77184 Émerainville" });
    const quote = async (q: { clientId: Id<"clients">; name: string; type: string; date: Day; start: string; end: string; guests: number; lines: Doc<"quotes">["lines"]; discount?: number; sentOn: Day; views?: number[] }): Promise<Id<"quotes">> => {
      const discountCents = q.discount ?? 0;
      const id = await ctx.db.insert("quotes", {
        number: await nextNumber(ctx, "devis"), status: "envoye", clientId: q.clientId, eventName: q.name, eventType: q.type, eventDate: q.date, startTime: q.start, endTime: q.end, guests: q.guests, venue: "espace",
        lines: q.lines, discountCents, totalCents: quoteTotal({ lines: q.lines, discountCents }), vatMode: settings.vatMode, vatRateBp: settings.vatRateBp, depositPct: 50, balanceDays: 15, cautionCents: settings.cautionCents,
        message: "Voici ma proposition pour votre événement. Je reste disponible pour l'adapter avec vous.", validUntil: addDays(today, 30), token: newSecretToken(), clauses: filledClauses(settings, settings), company: companyOf(settings),
        createdAt: at(q.sentOn), updatedAt: at(q.sentOn), sentAt: at(q.sentOn), views: q.views ?? [],
      });
      await ensureOption(ctx, (await ctx.db.get(id))!);
      return id;
    };
    const signed = async (q: Parameters<typeof quote>[0], who: string, on: Day, way: "en_ligne" | "papier"): Promise<Id<"events">> => {
      const quoteId = await quote(q);
      const eventId = await signQuote(ctx, quoteId, { name: who, way }, { by: way === "papier" ? "equipe" : "client" });
      const d = (await ctx.db.get(quoteId))!;
      await ctx.db.patch(quoteId, { signature: { ...d.signature!, at: at(on) } });
      for (const i of await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", eventId)).collect())
        if (i.kind === "acompte") {
          await payInvoice(ctx, i._id, { on: today, by: "virement" }, { by: "equipe", userId });
          await ctx.db.patch(i._id, { issueOn: on, dueOn: addDays(on, 7), issuedAt: at(on), paidOn: addDays(on, 3) });
        }
      return eventId;
    };
    const tick = async (eventId: Id<"events">, keys: string[]) => {
      for (const t of await ctx.db.query("tasks").withIndex("by_event", (x) => x.eq("eventId", eventId)).collect()) if (t.key && keys.includes(t.key)) await ctx.db.patch(t._id, { doneAt: Date.now() });
    };
    const orders = async (eventId: Id<"events">, status: Record<string, Doc<"orders">["status"]>) => {
      for (const o of await ctx.db.query("orders").withIndex("by_event", (x) => x.eq("eventId", eventId)).collect()) {
        const key = Object.keys(vendors).find((k) => vendors[k] === o.vendorId)!;
        const s = status[key] ?? "confirmee";
        await ctx.db.patch(o._id, { status: s, sentAt: s === "a_envoyer" ? undefined : at(addDays(today, -9)), confirmedAt: s === "confirmee" || s === "facture" || s === "payee" ? at(addDays(today, -6)) : undefined, ...(s === "facture" || s === "payee" ? { invoice: { ref: `FA-${o.number.slice(-3)}`, cents: o.totalCents, dueOn: addDays(today, 20), at: at(addDays(today, -2)) } } : {}), ...(s === "payee" ? { paidOn: addDays(today, -1), paidBy: "virement" as const } : {}) });
      }
    };

    const mariam = await client("Mariam", "particulier", "06 39 98 11 22");
    const lea = await client("Léa", "particulier", "06 39 98 22 33");
    const studio = await client("Studio Exemple", "entreprise", "01 99 00 55 66");
    const salma = await client("Salma", "particulier", "06 39 98 33 44");
    const ines = await client("Inès et Yanis", "particulier", "06 39 98 44 55");
    const idriss = await client("Idriss", "particulier", "06 39 98 55 66");

    // 1. Dans une douzaine de jours : solde en retard
    const e1 = await signed({ clientId: mariam, name: "Anniversaire de Mariam", type: "Anniversaire", date: next(10, 6), start: "17:00", end: "02:00", guests: 35, lines: lines(["fes3", 1], ["chiffre", 2]), sentOn: addDays(today, -56) }, "Mariam", addDays(today, -53), "papier");
    for (const i of await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", e1)).collect())
      if (i.kind === "solde") await ctx.db.patch(i._id, { status: "emise", number: await nextNumber(ctx, "facture"), issueOn: addDays(today, -18), dueOn: addDays(today, -3), issuedAt: at(addDays(today, -18)), company: companyOf(settings), clientSnapshot: { name: "Mariam", address: "2 avenue de l'Exemple, 77184 Émerainville", email: "mariam@example.com", siret: "" } });
    await tick(e1, ["theme", "reservations"]);
    await orders(e1, { dj: "facture", menage: "envoyee" });
    await ctx.db.patch(e1, { insurance: { status: "demandee" }, choices: { guests: 35, guestsConfirmedAt: at(addDays(today, -4)) } });
    await tick(e1, ["invites"]);

    // 2. Trois semaines : assurance déposée, le client annonce un autre nombre d'invités
    const e2 = await signed({ clientId: lea, name: "Baptême de Liam", type: "Baptême", date: next(19, 0), start: "12:00", end: "22:00", guests: 40, lines: lines(["cel2", 1], ["traiteur", 40], ["nappe", 8]), sentOn: addDays(today, -42) }, "Léa", addDays(today, -40), "en_ligne");
    await tick(e2, ["theme", "reservations"]);
    await orders(e2, { traiteur: "confirmee", fleurs: "envoyee", menage: "a_envoyer" });
    await ctx.db.patch(e2, { insurance: { status: "deposee" }, choices: { guests: 46 } });

    // 3. Un événement d'entreprise, presque prêt
    const e3 = await signed({ clientId: studio, name: "Afterwork Studio Exemple", type: "Afterwork", date: next(24, 4), start: "18:00", end: "01:00", guests: 45, lines: lines(["sem", 1], ["mange", 12], ["napmange", 12], ["dj", 1], ["serveur", 2], ["traiteur", 45], ["orga", 1]), sentOn: addDays(today, -38) }, "Studio Exemple", addDays(today, -35), "en_ligne");
    await tick(e3, ["theme", "reservations"]);
    await orders(e3, { extras: "envoyee", menage: "a_envoyer" });
    await ctx.db.patch(e3, { insurance: { status: "verifiee" }, caution: { cents: settings.cautionCents, status: "recue", method: "cheque", receivedOn: addDays(today, -5), keptCents: 0 } });

    // 4. Une modification attend l'accord du client
    const before = lines(["cel3", 1], ["hsup", 1], ["hotesse", 1], ["traiteur", 45]);
    const e4 = await signed({ clientId: salma, name: "Henné de Salma", type: "Henné", date: next(40, 6), start: "15:00", end: "03:00", guests: 45, lines: before, sentOn: addDays(today, -21) }, "Salma", addDays(today, -20), "en_ligne");
    await orders(e4, { traiteur: "envoyee", fleurs: "a_envoyer", extras: "a_envoyer", menage: "a_envoyer" });
    const ev4 = (await ctx.db.get(e4))!;
    const dj = lines(["dj", 1])[0];
    const after = [...before, { ...dj, key: "dj" }];
    await ctx.db.insert("amendments", { number: await nextNumber(ctx, "modification"), eventId: e4, quoteId: ev4.quoteId!, status: "envoye", before: { lines: before, discountCents: 0, guests: 45, date: ev4.date, totalCents: ev4.totalCents }, after: { lines: after, discountCents: 0, guests: 45, date: ev4.date, totalCents: ev4.totalCents + dj.priceCents }, diffCents: dj.priceCents, note: "Ajout d'un DJ, comme convenu au téléphone.", createdAt: at(addDays(today, -1)), sentAt: at(addDays(today, -1)) });

    // 5. Un devis envoyé, lu deux fois, pas encore signé
    await quote({ clientId: ines, name: "Mariage d'Inès et Yanis", type: "Mariage", date: next(158, 6), start: "14:00", end: "02:00", guests: 50, lines: lines(["cel3", 1], ["orga", 1], ["dj", 1], ["regie", 1], ["traiteur", 50], ["serveur", 3]), discount: 10_000, sentOn: addDays(today, -7), views: [at(addDays(today, -5), 20), at(addDays(today, -2), 9)] });

    // 6. Un événement passé : sortie à terminer, caution à rendre, bilan à faire
    const e6 = await signed({ clientId: idriss, name: "Anniversaire d'Idriss", type: "Anniversaire", date: next(70, 6), start: "17:00", end: "02:00", guests: 40, lines: lines(["fes2", 1], ["chiffre", 2], ["serveur", 1]), sentOn: addDays(today, -78) }, "Idriss", addDays(today, -76), "en_ligne");
    const past = next(-20, 6);
    const q6 = (await ctx.db.get(e6))!.quoteId!;
    await ctx.db.patch(q6, { eventDate: past });
    await ctx.db.patch(e6, { date: past, status: "termine", insurance: { status: "verifiee" }, caution: { cents: settings.cautionCents, status: "recue", method: "cheque", receivedOn: addDays(past, -3), keptCents: 0 }, choices: { guests: 40, guestsConfirmedAt: at(addDays(past, -9)) } });
    for (const i of await ctx.db.query("invoices").withIndex("by_event", (x) => x.eq("eventId", e6)).collect())
      if (i.kind === "solde") {
        await payInvoice(ctx, i._id, { on: today, by: "virement" }, { by: "equipe", userId });
        await ctx.db.patch(i._id, { issueOn: addDays(past, -30), dueOn: addDays(past, -15), issuedAt: at(addDays(past, -30)), paidOn: addDays(past, -16) });
      }
    for (const t of await ctx.db.query("tasks").withIndex("by_event", (x) => x.eq("eventId", e6)).collect()) await ctx.db.patch(t._id, { doneAt: at(past), dueOn: addDays(past, -5) });
    await orders(e6, { ballons: "payee", extras: "payee", menage: "payee" });
    for (const o of await ctx.db.query("orders").withIndex("by_event", (x) => x.eq("eventId", e6)).collect()) if (o.vendorId === vendors.extras && o.invoice) await ctx.db.patch(o._id, { neededOn: past, invoice: { ...o.invoice, cents: 12_600 } });
    await ctx.db.insert("expenses", { eventId: e6, label: "Remplacement d'une chaise", category: "Réparation", cents: 3_800, on: addDays(past, 2) });
    const ok = (note?: string) => ROOMS.map((r) => ({ key: r.key, state: "ok" as const, photos: [], note }));
    await ctx.db.insert("inventories", { eventId: e6, phase: "entree", rooms: ok(), signature: { name: "Idriss", at: at(past, 13), way: "en_ligne" } });
    await ctx.db.insert("inventories", { eventId: e6, phase: "sortie", rooms: [...ROOMS.slice(0, 5).map((r) => ({ key: r.key, state: "ok" as const, photos: [] })), { key: "mobilier", state: "probleme" as const, photos: [], note: "Une chaise cassée", costCents: 4_500 }] });

    await requests(ctx, next);
    await ctx.db.insert("events", { kind: "visite", status: "confirme", name: "Visite, Fatou K.", type: "Visite", date: next(2, 3), startTime: "16:00", endTime: "16:45", guests: 2, venue: "espace", lines: [], discountCents: 0, totalCents: 0, choices: {}, insurance: { status: "attendue" }, caution: { cents: 0, status: "attendue", keptCents: 0 } });
    // les messages nés de ces gestes n'ont jamais existé : on ne garde pas leur trace
    for (const m of await ctx.db.query("emails").collect()) await ctx.db.delete(m._id);
    await log(ctx, { kind: "systeme", text: "Données de démonstration installées", by: "systeme" });
    return null;
  },
});

async function requests(ctx: MutationCtx, next: (n: number, dow: number) => Day): Promise<void> {
  const now = Date.now();
  const HOUR = 3_600_000;
  const add = async (r: { name: string; source: "site" | "entreprise" | "whatsapp"; type: string; date: Day; guests: number; wish: string; phone: string; email?: string; company?: string; ago: number; text: string }) => {
    const receivedAt = now - r.ago * HOUR;
    const id = await ctx.db.insert("requests", { status: "nouveau", source: r.source, name: r.name, company: r.company, email: r.email, phone: r.phone, eventType: r.type, eventDate: r.date, guests: r.guests, wish: r.wish, details: [], receivedAt, lastMessageAt: receivedAt });
    await ctx.db.insert("requestMessages", { requestId: id, from: "client", channel: r.source === "whatsapp" ? "whatsapp" : "site", body: r.text, at: receivedAt });
  };
  await add({ name: "Nadia B.", source: "site", type: "Baptême", date: next(70, 6), guests: 40, wish: "Décoration blanche, repas assis", phone: "06 39 98 12 34", email: "nadia@example.com", ago: 2, text: "Bonjour, je cherche un lieu pour le baptême de mon fils. Nous serons une quarantaine.\n\nJ'aimerais une décoration dans les tons blancs. Est-il possible de visiter ?" });
  await add({ name: "Awa D.", source: "whatsapp", type: "Anniversaire", date: next(105, 6), guests: 30, wish: "DJ, cocktail", phone: "06 39 98 45 67", ago: 19, text: "Bonsoir, je voudrais fêter les 50 ans de ma sœur. Est-ce que vous avez un DJ ?" });
  await add({ name: "Camille Martin", company: "Société Exemple", source: "entreprise", type: PRO_TYPES[0], date: next(62, 4), guests: 25, wish: "Déjeuner sur place", phone: "01 99 00 12 34", email: "camille@example.com", ago: 44, text: "Nous organisons une journée de travail, avec déjeuner sur place pour 25 personnes. Pouvez-vous nous faire une proposition ?" });
}
