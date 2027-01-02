import { afterEach, describe, expect, it, vi } from "vitest";
import { makeFunctionReference, type DefaultFunctionArgs } from "convex/server";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_FAILED } from "../convex/lib/authCore";
import { clean } from "../convex/model/core";
import { emailHtml } from "../convex/lib/emailHtml";
import { toCsv } from "../shared/finances";
import { safeNext } from "../src/components/auth/frame";
import { hub } from "./support";

/** Ce qu'une personne sans compte peut appeler. Tout ajout ici se décide : la fonction doit alors se protéger elle-même. */
const OPEN = [
  "auth:status", "auth:setup", "auth:signIn", "auth:signOut", "auth:token", "auth:requestReset", "auth:readLink", "auth:useLink",
  "portal:view", "portal:opened", "portal:sign", "portal:refuse", "portal:ask", "portal:accept", "portal:decline", "portal:guests", "portal:style", "portal:signInventory", "portal:uploadUrl", "portal:depositInsurance",
];
/** Ce que l'équipe ne peut pas faire. Une fonction réservée qui manque ici, ou l'inverse, fait échouer le test. */
const ADMIN = [
  "auth:team", "auth:invite", "auth:memberLink", "auth:cancelInvite", "auth:setAccess",
  "catalog:setCosts",
  "dossier:cancel", "dossier:saveExpense", "dossier:removeExpense", "dossier:closeReview", "dossier:reopenReview", "dossier:applyCost",
  "finances:overview", "finances:expense", "finances:saveExpense", "finances:removeExpense", "finances:exportRows",
  "site:publish",
];

type Json = { type: string; value?: unknown; tableName?: string; optional?: boolean; fieldType?: Json; keys?: Json; values?: Json };
/** Une valeur qui passe la vérification des arguments : c'est alors le garde de la fonction qui répond. */
function sample(j: Json): unknown {
  switch (j.type) {
    case "id": return `1${j.tableName}`;
    case "string": return "2027-06";
    case "number": return 1;
    case "boolean": return true;
    case "null": case "any": return null;
    case "literal": return j.value;
    case "array": return [];
    case "union": return sample((j.value as Json[])[0]);
    case "record": return {};
    case "object": return Object.fromEntries(Object.entries(j.value as Record<string, { fieldType: Json; optional: boolean }>).filter(([, f]) => !f.optional).map(([k, f]) => [k, sample(f.fieldType)]));
    default: throw new Error(`Type d'argument inconnu : ${j.type}`);
  }
}
interface Registered { isPublic?: boolean; isQuery?: boolean; isMutation?: boolean; exportArgs(): string }
type Kind = "query" | "mutation" | "action";
const files = import.meta.glob<Record<string, unknown>>(["../convex/**/*.ts", "!../convex/_generated/**"], { eager: true });
const PUBLIC = Object.entries(files).flatMap(([file, mod]) => Object.entries(mod).flatMap(([name, f]) => {
  const x = f as Registered;
  if (typeof f !== "function" || !x.isPublic || file.endsWith("/lib/functions.ts")) return [];
  const kind: Kind = x.isQuery ? "query" : x.isMutation ? "mutation" : "action";
  return [{ name: `${file.slice("../convex/".length, -3)}:${name}`, kind, args: sample(JSON.parse(x.exportArgs()) as Json) as DefaultFunctionArgs }];
}));
type Caller = Pick<Awaited<ReturnType<typeof hub>>["t"], Kind>;
/** Le message d'erreur, ou `null` si l'appel a réussi. */
async function call(who: Caller, f: (typeof PUBLIC)[number]): Promise<string | null> {
  try {
    if (f.kind === "query") await who.query(makeFunctionReference<"query">(f.name), f.args);
    else if (f.kind === "mutation") await who.mutation(makeFunctionReference<"mutation">(f.name), f.args);
    else await who.action(makeFunctionReference<"action">(f.name), f.args);
    return null;
  } catch (e) {
    return String((e as Error).message);
  }
}
async function team(h: Awaited<ReturnType<typeof hub>>, role: "admin" | "equipe" = "equipe") {
  const { url } = (await h.me.mutation(api.auth.invite, { email: "nora@example.com", name: "Nora", role })).value;
  const r = await h.t.mutation(api.auth.useLink, { secret: url.split("#")[1], password: "un-bon-secret-27" });
  if (!r.ok) throw new Error(r.error);
  const who = (await h.t.mutation(internal.auth.touch_, { session: r.session }))!;
  return { userId: who.userId, me: h.t.withIdentity({ subject: who.userId, sid: who.sid }) };
}
afterEach(() => vi.unstubAllEnvs());

describe("portes d'entrée", () => {
  it("toute fonction publique refuse une personne sans compte, sauf la liste blanche", async () => {
    const { t } = await hub();
    expect(PUBLIC.length).toBeGreaterThan(100);
    const open: string[] = [];
    for (const f of PUBLIC) {
      const error = await call(t, f);
      if (!error?.includes("Connexion requise")) open.push(f.name);
    }
    expect(open.sort()).toEqual([...OPEN].sort());
  });
  it("les fonctions réservées à l'administration sont exactement celles prévues", async () => {
    const h = await hub();
    const { me } = await team(h);
    const refused: string[] = [];
    for (const f of PUBLIC) if (!OPEN.includes(f.name) && (await call(me, f))?.includes("administre le hub")) refused.push(f.name);
    // les réglages sont réservés en entier
    const settings = PUBLIC.filter((f) => f.name.startsWith("settings:")).map((f) => f.name);
    expect(refused.sort()).toEqual([...ADMIN, ...settings].sort());
  });
});

describe("connexion", () => {
  it("bloque une adresse inconnue comme une adresse connue, sans la garder en clair", async () => {
    const { t } = await hub();
    const tries = async (email: string) => {
      const out = [];
      for (let i = 0; i <= MAX_FAILED; i++) out.push(await t.mutation(api.auth.signIn, { email, password: "mauvais" }));
      return out;
    };
    expect(await tries("personne@example.com")).toEqual(await tries("aissa@example.com"));
    const rows = await t.run((ctx) => ctx.db.query("rateLimits").collect());
    expect(JSON.stringify(rows)).not.toContain("personne");
    expect(Math.max(...rows.map((r) => r.times.length))).toBe(MAX_FAILED);
  });
  it("limite les essais du code d'installation", async () => {
    vi.stubEnv("SETUP_CODE", "le-vrai-code");
    const { t } = await hub(false);
    const go = (code: string) => t.mutation(api.auth.setup, { name: "Aïssa", email: "a@example.com", password: "un-bon-secret-27", code });
    for (let i = 0; i < MAX_FAILED; i++) expect(await go(`essai-${i}`)).toMatchObject({ ok: false, error: expect.stringContaining("n'est pas le bon") });
    expect(await go("le-vrai-code")).toMatchObject({ ok: false, error: expect.stringContaining("Trop d'essais") });
  });
  it("une adresse de retour reste dans le hub", () => {
    for (const bad of ["https://pirate.example", "//pirate.example", "/\\pirate.example", "javascript:alert(1)", "", null]) expect(safeNext(bad)).toBe("/");
    expect(safeNext("/devis?fiche=1")).toBe("/devis?fiche=1");
  });
});

describe("messages", () => {
  it("un lien d'accès disparaît de la base une fois le message parti, ou refusé", async () => {
    const h = await hub();
    for (const error of [undefined, "La messagerie a refusé l'envoi (500)."]) {
      const id = await h.t.run((ctx) => ctx.db.insert("emails", { to: "n@example.com", subject: "Accès", body: "Bonjour", kind: "acces", status: "attente", createdAt: 0, action: { label: "Créer", url: "https://hub.invalid/mot-de-passe#secret" } }));
      await h.t.mutation(internal.outbox.done_, { id, error });
      expect(JSON.stringify(await h.t.run((ctx) => ctx.db.get(id)))).not.toContain("secret");
      if (error) await expect(h.me.mutation(api.outbox.retry, { id })).rejects.toThrow(/nouveau lien/);
    }
  });
  it("sans messagerie, le lien d'invitation ne s'écrit nulle part en clair", async () => {
    const h = await hub();
    const { url } = (await h.me.mutation(api.auth.invite, { email: "n@example.com", name: "N", role: "equipe" })).value;
    const dump = await h.t.run(async (ctx) => JSON.stringify([await ctx.db.query("emails").collect(), await ctx.db.query("authLinks").collect(), await ctx.db.query("undos").collect()]));
    expect(dump).not.toContain(url.split("#")[1]);
  });
  it("le texte d'un client ne devient jamais du HTML ni une adresse dangereuse", () => {
    const html = emailHtml({ subject: "<script>1</script>", body: '<img src=x onerror="alert(1)">', action: { label: "<b>Voir</b>", url: 'https://hub.invalid/"><script>' } } as never, "<i>Aïssa</i>");
    expect(html).not.toMatch(/<script|<img src=x|<b>Voir|<i>Aïssa/i);
  });
  it("retire les caractères qui inversent le sens de lecture", () => expect(clean("facture\u202efdp.exe\u2066")).toBe("facturefdp.exe"));
  it("un tableur n'exécute pas un nom de client", () => {
    const csv = toCsv([["=HYPERLINK(1)", "+33", "-2", "@x", "\t=1", "Léa"]]);
    expect(csv).toContain("'=HYPERLINK(1);'+33;'-2;'@x;'\t=1;Léa");
  });
});

describe("rôle « équipe »", () => {
  it("ne lit aucune marge, aucun bilan, aucune dépense", async () => {
    const h = await hub();
    const { me } = await team(h);
    const event = await h.t.run(async (ctx) => (await ctx.db.query("events").collect()).find((e) => e.kind === "evenement" && e.status === "termine")!);
    const vendorId = await h.t.run(async (ctx) => (await ctx.db.query("vendors").first())!._id);
    await h.t.run((ctx) => ctx.db.insert("expenses", { eventId: event._id, vendorId, label: "Bougies", category: "Fournitures", cents: 4_200, on: event.date }));
    await h.t.run((ctx) => ctx.db.patch(event._id, { review: { at: 1, note: "Note du bilan" } }));
    await h.t.run((ctx) => ctx.db.insert("activity", { at: Date.now(), kind: "bilan", text: "Bilan conclu, marge de 900 €", by: "equipe", eventId: event._id }));
    const read = async (who: typeof h.me) => ({ dossier: (await who.query(api.dossier.get, { id: event._id }))!, home: await who.query(api.home.today, {}), done: await who.query(api.events.done, {}), list: await who.query(api.catalog.list, {}), vendor: (await who.query(api.vendors.get, { id: vendorId }))! });
    const boss = await read(h.me);
    expect(boss.dossier.bilan).not.toBeNull();
    expect(boss.home.stats.finances).not.toBeNull();
    expect(JSON.stringify(boss)).toMatch(/Bilan conclu, marge|Note du bilan/);
    const nora = await read(me);
    expect(nora.dossier).toMatchObject({ bilan: null, advice: null, expenses: [] });
    expect(nora.dossier.event.planned).toBeUndefined();
    expect(nora.home.stats.finances).toBeNull();
    expect(nora.done.finished.every((e) => e.margin === null)).toBe(true);
    expect([...nora.list, ...nora.vendor.rates].every((i) => i.marginCents === null && i.marginPct === null)).toBe(true);
    expect(nora.vendor.expenses).toEqual([]);
    expect(JSON.stringify(nora)).not.toMatch(/marge|Note du bilan|"bilan"\s*,|Bougies/);
    // le travail de tous les jours reste entier
    expect(nora.list.some((i) => i.unitCostCents > 0)).toBe(true);
    expect(nora.dossier.invoices).toEqual(boss.dossier.invoices);
  });
  it("change une prestation sans pouvoir toucher son coût", async () => {
    const h = await hub();
    const { me } = await team(h);
    const item = (await h.me.query(api.catalog.list, {})).find((i) => i.costCents > 0 && !i.costPending && !i.components?.length && !i.internal)!;
    const fields = { name: item.name, category: item.category, unit: item.unit, priceCents: item.priceCents + 100, source: item.source, vendorId: item.vendorId, stockItemId: item.stockItemId };
    await me.mutation(api.catalog.update, { id: item._id, ...fields });
    expect(await h.t.run((ctx) => ctx.db.get(item._id))).toMatchObject({ priceCents: item.priceCents + 100, costCents: item.costCents });
    await expect(me.mutation(api.catalog.update, { id: item._id, ...fields, costCents: 1 })).rejects.toThrow(/administre/);
    const { value: id } = await me.mutation(api.catalog.create, { ...fields, name: "Nouvelle" });
    expect(await h.t.run((ctx) => ctx.db.get(id))).toMatchObject({ costCents: 0, costPending: true });
  });
  it("n'annule pas l'action d'une autre personne, ni les siennes d'avant un changement de rôle", async () => {
    const h = await hub();
    const nora = await team(h, "admin");
    const expense = { label: "Nappes", category: "Fournitures", cents: 100, on: "2026-01-02" };
    const mine = (await h.me.mutation(api.finances.saveExpense, expense)).undoId!;
    await expect(nora.me.mutation(api.undo.run, { undoId: mine })).rejects.toThrow();
    const hers = (await nora.me.mutation(api.finances.saveExpense, expense)).undoId!;
    await h.me.mutation(api.auth.setAccess, { userId: nora.userId, role: "equipe" });
    await expect(nora.me.mutation(api.undo.run, { undoId: hers })).rejects.toThrow();
    await h.me.mutation(api.undo.run, { undoId: mine });
  });
});

describe("espace client", () => {
  it("ne laisse passer ni coût, ni prestataire, ni jeton, ni la fiche d'un autre client", async () => {
    const h = await hub();
    const all = await h.t.run(async (ctx) => ({ quotes: await ctx.db.query("quotes").collect(), clients: await ctx.db.query("clients").collect(), vendors: await ctx.db.query("vendors").collect() }));
    const sent = all.quotes.filter((q) => q.status !== "brouillon");
    expect(sent.length).toBeGreaterThan(1);
    for (const q of sent) {
      // le coût des dégâts d'un état des lieux est montré au client, qui le signe
      const text = JSON.stringify(await h.t.query(api.portal.view, { token: q.token }), (key, value: unknown) => (key === "rooms" ? undefined : value));
      expect(text).not.toMatch(/"(costCents|frozen|leaves|vendorId|marginCents|plannedCents|token|tokenHash|notes|ip)":/);
      for (const o of all.quotes) if (o._id !== q._id) expect(text).not.toContain(o.token);
      for (const c of all.clients) if (c._id !== q.clientId && c.email) expect(text).not.toContain(c.email);
      for (const x of all.vendors) if (x.email) expect(text).not.toContain(x.email);
    }
  });
  it("un jeton faux, court ou d'un brouillon ne donne rien", async () => {
    const h = await hub();
    const draft = await h.t.run(async (ctx) => (await ctx.db.query("quotes").collect()).find((q) => q.status === "brouillon"));
    for (const token of ["", "a", "A".repeat(43), ...(draft ? [draft.token] : [])]) expect(Object.keys(await h.t.query(api.portal.view, { token })).sort()).toEqual(["contact", "state"]);
  });
});

describe("fichiers", () => {
  it("refuse une page web ou une image SVG, et retire ce qui n'a été rattaché à rien", async () => {
    const h = await hub();
    const put = (type: string) => h.t.run((ctx) => ctx.storage.store(new Blob(["<svg onload=alert(1)>"], { type })));
    for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml"]) await expect(h.me.mutation(api.files.save, { storageId: await put(type), name: "x" })).rejects.toThrow(/photos et les PDF/);
    const kept = await put("application/pdf");
    await h.me.mutation(api.files.save, { storageId: kept, name: "facture.pdf" });
    const left = async () => (await h.t.run((ctx) => ctx.db.system.query("_storage").collect())).map((f) => f._id as Id<"_storage">);
    await h.t.mutation(internal.daily.run, {});
    expect((await left()).length).toBeGreaterThan(1);
    vi.useFakeTimers({ now: Date.now() + 2 * 86_400_000, toFake: ["Date"] });
    try {
      await h.t.mutation(internal.daily.run, {});
    } finally {
      vi.useRealTimers();
    }
    const after = await left();
    expect(after).toContain(kept);
    const filed = await h.t.run(async (ctx) => (await ctx.db.query("files").collect()).map((f) => f.storageId));
    expect(after.every((id) => filed.includes(id))).toBe(true);
  });
});
