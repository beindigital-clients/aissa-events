import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_FAILED, newSecretToken, sha256Hex } from "../convex/lib/authCore";
import { hub, type T } from "./support";

const PASSWORD = "essai-hub-2027";
const secretOf = (url: string): string => url.split("#")[1];
/** La personne derrière un jeton d'accès, comme le ferait le navigateur. */
async function as(t: T, session: string) {
  const who = (await t.mutation(internal.auth.touch_, { session }))!;
  return { ...who, me: t.withIdentity({ subject: who.userId, sid: who.sid }) };
}
async function invited(h: Awaited<ReturnType<typeof hub>>, role: "admin" | "equipe" = "equipe") {
  const { value } = await h.me.mutation(api.auth.invite, { email: "Nora@Example.com ", name: "Nora", role });
  const r = await h.t.mutation(api.auth.useLink, { secret: secretOf(value.url), password: "un-bon-secret-27" });
  if (!r.ok) throw new Error(r.error);
  return { session: r.session, url: value.url, ...(await as(h.t, r.session)) };
}
/** Un lien « mot de passe oublié » en circulation : la base n'en garde que l'empreinte, le test le fabrique donc lui-même. */
async function forgotten(t: T, userId: Id<"users">, email: string): Promise<string> {
  const secret = newSecretToken();
  await t.run(async (ctx) => void (await ctx.db.insert("authLinks", { kind: "reset", tokenHash: await sha256Hex(secret), userId, email, expiresAt: Date.now() + 3_600_000 })));
  return secret;
}

describe("connexion", () => {
  it("bloque après trop d'essais, même avec le bon mot de passe", async () => {
    const { t } = await hub();
    for (let i = 0; i < MAX_FAILED; i++) expect((await t.mutation(api.auth.signIn, { email: "aissa@example.com", password: "mauvais" })).ok).toBe(false);
    expect(await t.mutation(api.auth.signIn, { email: "aissa@example.com", password: PASSWORD })).toMatchObject({ ok: false, error: expect.stringContaining("Trop d'essais") });
  });
  it("répond pareil pour une adresse inconnue et un mauvais mot de passe", async () => {
    const { t } = await hub();
    const a = await t.mutation(api.auth.signIn, { email: "aissa@example.com", password: "mauvais" });
    expect(await t.mutation(api.auth.signIn, { email: "personne@example.com", password: "mauvais" })).toEqual(a);
    expect(await t.mutation(api.auth.requestReset, { email: "personne@example.com" })).toBeNull();
  });
  it("ne garde ni mot de passe ni jeton en clair", async () => {
    const h = await hub();
    const n = await invited(h);
    const dump = await h.t.run(async (ctx) => JSON.stringify([await ctx.db.query("credentials").collect(), await ctx.db.query("authSessions").collect(), await ctx.db.query("authLinks").collect()]));
    for (const secret of [PASSWORD, "un-bon-secret-27", n.session, secretOf(n.url)]) expect(dump).not.toContain(secret);
  });
  it("l'installation ne sert qu'une fois", async () => {
    const { t } = await hub();
    expect((await t.mutation(api.auth.setup, { name: "Pirate", email: "p@example.com", password: "un-bon-secret-27" })).ok).toBe(false);
  });
});

describe("liens", () => {
  it("une invitation sert une fois, avec le rôle choisi par l'administratrice", async () => {
    const h = await hub();
    const n = await invited(h);
    expect(await n.me.query(api.auth.me, {})).toMatchObject({ email: "nora@example.com", role: "equipe" });
    expect((await h.t.mutation(api.auth.useLink, { secret: secretOf(n.url), password: "un-bon-secret-27" })).ok).toBe(false);
  });
  it("une nouvelle invitation ou un retrait rend l'ancienne inutilisable", async () => {
    const { t, me } = await hub();
    const first = (await me.mutation(api.auth.invite, { email: "n@example.com", name: "N", role: "equipe" })).value.url;
    const second = (await me.mutation(api.auth.invite, { email: "n@example.com", name: "N", role: "equipe" })).value.url;
    expect(await t.query(api.auth.readLink, { secret: secretOf(first) })).toBeNull();
    const { invitations } = await me.query(api.auth.team, {});
    expect(JSON.stringify(invitations)).not.toContain("tokenHash");
    await me.mutation(api.auth.cancelInvite, { id: invitations[0]._id });
    expect(await t.query(api.auth.readLink, { secret: secretOf(second) })).toBeNull();
  });
  it("un nouveau mot de passe coupe les appareils et les autres liens", async () => {
    const h = await hub();
    const n = await invited(h);
    const a = (await h.me.mutation(api.auth.memberLink, { userId: n.userId })).value.url;
    const other = await forgotten(h.t, n.userId, "nora@example.com");
    expect((await h.t.mutation(api.auth.useLink, { secret: secretOf(a), password: "encore-un-secret-27" })).ok).toBe(true);
    expect((await h.t.mutation(api.auth.useLink, { secret: other, password: "troisieme-secret-27" })).ok).toBe(false);
    await expect(n.me.query(api.auth.me, {})).rejects.toThrow();
  });
  it("changer son mot de passe garde l'appareil courant et rend le lien d'oubli inutile", async () => {
    const h = await hub();
    const n = await invited(h);
    const link = await forgotten(h.t, n.userId, "nora@example.com");
    expect(await h.t.query(api.auth.readLink, { secret: link })).toMatchObject({ kind: "reset" });
    expect((await n.me.mutation(api.auth.changePassword, { current: "faux", next: "encore-un-secret-27" })).value.error).toBeTruthy();
    expect((await n.me.mutation(api.auth.changePassword, { current: "un-bon-secret-27", next: "encore-un-secret-27" })).value.error).toBeNull();
    expect(await n.me.query(api.auth.me, {})).toMatchObject({ name: "Nora" });
    expect(await h.t.query(api.auth.readLink, { secret: link })).toBeNull();
  });
  it("un accès désactivé ne revient pas par un lien", async () => {
    const h = await hub();
    const n = await invited(h);
    const url = (await h.me.mutation(api.auth.memberLink, { userId: n.userId })).value.url;
    await h.me.mutation(api.auth.setAccess, { userId: n.userId, disabled: true });
    expect((await h.t.mutation(api.auth.useLink, { secret: secretOf(url), password: "encore-un-secret-27" })).ok).toBe(false);
    expect((await h.t.mutation(api.auth.signIn, { email: "nora@example.com", password: "un-bon-secret-27" })).ok).toBe(false);
    await expect(n.me.query(api.auth.me, {})).rejects.toThrow();
    await expect(h.me.mutation(api.auth.memberLink, { userId: n.userId })).rejects.toThrow(/Réactivez/);
  });
});

describe("rôle « équipe »", () => {
  it("ne lit ni ne change les réglages et les accès", async () => {
    const h = await hub();
    const { me, userId } = await invited(h);
    const s = await h.me.query(api.settings.get, {});
    const denied = [
      () => me.query(api.settings.get, {}), () => me.query(api.settings.connections, {}), () => me.query(api.auth.team, {}),
      () => me.mutation(api.settings.saveFixedCosts, { costs: [] }), () => me.mutation(api.settings.saveChecklist, { steps: [] }), () => me.mutation(api.settings.saveRun, { steps: [] }), () => me.mutation(api.settings.saveClauses, { clauses: s.clauses }),
      () => me.mutation(api.settings.resetClauses, {}), () => me.mutation(api.settings.resetPreparation, { what: "run" }), () => me.mutation(api.settings.reviewContract, {}), () => me.mutation(api.settings.showGuide, { show: true }), () => me.mutation(api.settings.testMail, {}),
      () => me.mutation(api.auth.invite, { email: "x@example.com", name: "X", role: "admin" }), () => me.mutation(api.auth.setAccess, { userId, role: "admin" }), () => me.mutation(api.auth.memberLink, { userId: h.userId }),
    ];
    for (const f of denied) await expect(f()).rejects.toThrow(/administre/);
  });
  it("ne voit jamais un message qui porte un lien d'accès", async () => {
    const h = await hub();
    const { me } = await invited(h);
    const mail = await h.t.run(async (ctx) => (await ctx.db.query("emails").collect()).find((m) => m.kind === "acces")!);
    expect((await me.query(api.outboxView.list, { only: "tous" })).rows).toEqual([]);
    expect(await me.query(api.outboxView.get, { id: mail._id })).toBeNull();
    expect(JSON.stringify(await h.me.query(api.outboxView.list, { only: "tous" }))).not.toContain("mot-de-passe#");
  });
  it("ne déconnecte pas l'appareil de quelqu'un d'autre", async () => {
    const h = await hub();
    const { me } = await invited(h);
    await expect(me.mutation(api.auth.disconnect, { id: h.sid as Id<"authSessions"> })).rejects.toThrow();
    await me.mutation(api.auth.disconnect, {});
    expect(await h.me.query(api.auth.me, {})).toMatchObject({ role: "admin" });
    expect(await me.query(api.auth.devices, {})).toHaveLength(1);
  });
  it("l'administratrice ne peut pas se retirer elle-même son accès", async () => {
    const { me, userId } = await hub();
    await expect(me.mutation(api.auth.setAccess, { userId, role: "equipe" })).rejects.toThrow();
  });
});
