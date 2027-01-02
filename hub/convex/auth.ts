/**
 * Connexion par adresse e-mail et mot de passe. Le premier compte (`setup`) administre le hub ; les autres entrent par invitation.
 * `signIn` donne un jeton d'accès secret gardé par le navigateur ; `token` l'échange contre un jeton d'identité signé de 30 minutes,
 * que Convex vérifie (`auth.config.ts`, clé publiée par `http.ts`).
 *
 * Variables Convex : `APP_URL` (liens des messages), `RESEND_API_KEY` et `EMAIL_FROM` (envoi), `SETUP_CODE` (protège l'installation).
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  FAILED_WINDOW_MS, INVITE_MS, MAX_RESET_REQUESTS, MAX_SESSIONS_PER_USER, RESET_MS, RESET_WINDOW_MS, SESSION_MS, TOUCH_MS,
  burnTime, checkPassword, cleanName, generateSigningKey, hashSecret, isSecretToken, newSecretToken, normalizeEmail, recent, sha256Hex, signIdentity, tooManyFailures, verifySecret,
} from "./lib/authCore";
import { currentUser, fail, mutation, publicAction, publicMutation, publicQuery, query, requireAdmin } from "./lib/functions";
import { mailReady, queueEmail } from "./model/mail";

export const AUDIENCE = "aissa-hub";
type Fail = { ok: false; error: string };
type SessionResult = { ok: true; session: string } | Fail;
const no = (error: string): Fail => ({ ok: false, error });

async function openSession(ctx: MutationCtx, userId: Id<"users">, device?: string): Promise<string> {
  const token = newSecretToken();
  const now = Date.now();
  await ctx.db.insert("authSessions", { userId, tokenHash: await sha256Hex(token), createdAt: now, lastUsedAt: now, expiresAt: now + SESSION_MS, device: device?.slice(0, 160) });
  const live = (await ctx.db.query("authSessions").withIndex("by_user", (q) => q.eq("userId", userId)).collect()).filter((s) => s.revokedAt === undefined && s.expiresAt > now);
  for (const old of live.sort((a, b) => a.lastUsedAt - b.lastUsedAt).slice(0, Math.max(0, live.length - MAX_SESSIONS_PER_USER))) await ctx.db.patch(old._id, { revokedAt: now });
  return token;
}

async function revokeAll(ctx: MutationCtx, userId: Id<"users">, except?: string): Promise<void> {
  for (const s of await ctx.db.query("authSessions").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) if (s.revokedAt === undefined && s._id !== except) await ctx.db.patch(s._id, { revokedAt: Date.now() });
}

/** Un mot de passe changé ou un accès coupé rend inutilisables les liens « mot de passe oublié » encore en circulation. */
async function revokeLinks(ctx: MutationCtx, email: string): Promise<void> {
  for (const l of await ctx.db.query("authLinks").withIndex("by_email", (q) => q.eq("email", email)).collect()) if (l.kind === "reset" && l.usedAt === undefined) await ctx.db.patch(l._id, { usedAt: Date.now() });
}

const sessionOf = async (ctx: QueryCtx, token: string): Promise<Doc<"authSessions"> | null> => {
  if (!isSecretToken(token)) return null;
  const hash = await sha256Hex(token);
  const s = await ctx.db.query("authSessions").withIndex("by_token", (q) => q.eq("tokenHash", hash)).unique();
  return s && s.revokedAt === undefined && s.expiresAt > Date.now() ? s : null;
};
/** Essais ratés sans compte à qui les compter : adresse inconnue, code d'installation. Au-delà de la limite, plus rien ne s'écrit. */
const failuresOf = (ctx: QueryCtx, key: string) => ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", key)).unique();
async function countFailure(ctx: MutationCtx, key: string, now: number): Promise<void> {
  const row = await failuresOf(ctx, key);
  const times = [...recent(row?.times, now, FAILED_WINDOW_MS), now];
  if (row) await ctx.db.patch(row._id, { times });
  else await ctx.db.insert("rateLimits", { key, times });
}
const credentialOf = (ctx: QueryCtx, email: string) => ctx.db.query("credentials").withIndex("by_email", (q) => q.eq("email", email)).unique();

// ------------------------------------------------------------------------------------------------ avant la connexion

/** En ligne, le code est obligatoire : sinon la première personne qui trouve l'adresse deviendrait administratrice. */
const codeNeeded = (): boolean => !!process.env.SETUP_CODE || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.CONVEX_SITE_URL ?? "");

export const status = publicQuery({ args: {}, handler: async (ctx) => ({ needsSetup: (await ctx.db.query("credentials").first()) === null, emailReady: mailReady(), codeNeeded: codeNeeded() }) });

/** Crée le premier compte. Possible une seule fois, avec le code `SETUP_CODE` dès que le hub est en ligne. */
export const setup = publicMutation({
  args: { name: v.string(), email: v.string(), password: v.string(), code: v.optional(v.string()), device: v.optional(v.string()) },
  handler: async (ctx, a): Promise<SessionResult> => {
    if (await ctx.db.query("credentials").first()) return no("Le hub est déjà installé. Connectez-vous.");
    if (codeNeeded()) {
      if (!process.env.SETUP_CODE) return no("Le code d'installation n'est pas encore défini. Demandez à la personne qui a installé le hub.");
      const now = Date.now();
      if (tooManyFailures((await failuresOf(ctx, "installation"))?.times, now)) return no("Trop d'essais. Attendez quinze minutes.");
      if (a.code?.trim() !== process.env.SETUP_CODE) {
        await countFailure(ctx, "installation", now);
        return no("Le code d'installation n'est pas le bon.");
      }
    }
    const email = normalizeEmail(a.email);
    const name = cleanName(a.name);
    if (!name) return no("Indiquez votre nom.");
    if (!email) return no("Cette adresse e-mail n'est pas valide.");
    const problem = checkPassword(a.password, email);
    if (problem) return no(problem);
    const userId = await ctx.db.insert("users", { name, email, role: "admin" });
    await ctx.db.insert("credentials", { userId, email, ...(await hashSecret(a.password)) });
    return { ok: true, session: await openSession(ctx, userId, a.device) };
  },
});

/** Les refus sont rendus, pas levés : ainsi le compte des essais ratés est bien enregistré. Même réponse que l'adresse existe ou non. */
export const signIn = publicMutation({
  args: { email: v.string(), password: v.string(), device: v.optional(v.string()) },
  handler: async (ctx, a): Promise<SessionResult> => {
    const wrong = no("L'adresse e-mail ou le mot de passe n'est pas le bon.");
    const email = normalizeEmail(a.email);
    const cred = email ? await credentialOf(ctx, email) : null;
    const now = Date.now();
    const tooMany = no("Trop d'essais. Attendez quinze minutes, ou choisissez un nouveau mot de passe.");
    if (!cred) {
      const key = `connexion:${await sha256Hex(email ?? "")}`;
      if (tooManyFailures((await failuresOf(ctx, key))?.times, now)) return tooMany;
      await burnTime(a.password);
      await countFailure(ctx, key, now);
      return wrong;
    }
    if (tooManyFailures(cred.failedAttempts, now)) return tooMany;
    const user = await ctx.db.get(cred.userId);
    if (!(await verifySecret(a.password, cred)) || !user) {
      await ctx.db.patch(cred._id, { failedAttempts: [...recent(cred.failedAttempts, now, FAILED_WINDOW_MS), now] });
      return wrong;
    }
    if (user.disabledAt !== undefined) return no("Cet accès a été désactivé.");
    await ctx.db.patch(cred._id, { failedAttempts: undefined });
    return { ok: true, session: await openSession(ctx, user._id, a.device) };
  },
});

export const signOut = publicMutation({
  args: { session: v.string() },
  handler: async (ctx, { session }): Promise<null> => {
    const s = await sessionOf(ctx, session);
    if (s) await ctx.db.patch(s._id, { revokedAt: Date.now() });
    return null;
  },
});

/** Jeton d'identité pour cet accès. `null` si l'accès n'existe plus. */
export const token = publicAction({
  args: { session: v.string() },
  handler: async (ctx, { session }): Promise<{ jwt: string; expiresAt: number } | null> => {
    const who: { userId: Id<"users">; sid: Id<"authSessions"> } | null = await ctx.runMutation(internal.auth.touch_, { session });
    if (!who) return null;
    let key: Doc<"signingKeys"> | null = await ctx.runQuery(internal.auth.key_, {});
    if (!key) key = await ctx.runMutation(internal.auth.addKey_, await generateSigningKey());
    return signIdentity(key, { issuer: process.env.CONVEX_SITE_URL ?? "https://hub.invalid", audience: AUDIENCE, userId: who.userId, sessionId: who.sid, now: Date.now() });
  },
});

/** Réponse toujours identique, que l'adresse existe ou non. */
export const requestReset = publicMutation({
  args: { email: v.string() },
  handler: async (ctx, a): Promise<null> => {
    const email = normalizeEmail(a.email);
    const cred = email ? await credentialOf(ctx, email) : null;
    const now = Date.now();
    if (!cred) return null;
    const asked = recent(cred.resetRequests, now, RESET_WINDOW_MS);
    if (asked.length >= MAX_RESET_REQUESTS) return null;
    await ctx.db.patch(cred._id, { resetRequests: [...asked, now] });
    const user = await ctx.db.get(cred.userId);
    if (!user || user.disabledAt !== undefined) return null;
    const link = await resetLink(ctx, cred);
    await queueEmail(ctx, { to: cred.email, toName: user.name, kind: "acces", subject: "Votre nouveau mot de passe", body: `Bonjour ${user.name},\n\nVous avez demandé un nouveau mot de passe pour le hub Aïssa Events. Le lien ci-dessous fonctionne pendant une heure, une seule fois.\n\nSi vous n'avez rien demandé, ne faites rien : votre mot de passe reste le même.`, action: { label: "Choisir un mot de passe", url: link }, now: true });
    return null;
  },
});

async function resetLink(ctx: MutationCtx, cred: Doc<"credentials">): Promise<string> {
  const secret = newSecretToken();
  await ctx.db.insert("authLinks", { kind: "reset", tokenHash: await sha256Hex(secret), userId: cred.userId, email: cred.email, expiresAt: Date.now() + RESET_MS });
  return `${process.env.APP_URL ?? ""}/mot-de-passe#${secret}`;
}

const linkOf = async (ctx: QueryCtx, secret: string): Promise<Doc<"authLinks"> | null> => {
  if (!isSecretToken(secret)) return null;
  const hash = await sha256Hex(secret);
  const link = await ctx.db.query("authLinks").withIndex("by_token", (q) => q.eq("tokenHash", hash)).unique();
  return link && link.usedAt === undefined && link.expiresAt > Date.now() ? link : null;
};

/** Ce que l'écran du lien affiche avant de demander le mot de passe. */
export const readLink = publicQuery({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    const link = await linkOf(ctx, secret);
    return link ? { kind: link.kind, email: link.email, name: link.name ?? "" } : null;
  },
});

export const useLink = publicMutation({
  args: { secret: v.string(), password: v.string(), name: v.optional(v.string()), device: v.optional(v.string()) },
  handler: async (ctx, a): Promise<SessionResult> => {
    const link = await linkOf(ctx, a.secret);
    if (!link) return no("Ce lien ne fonctionne plus. Demandez-en un nouveau.");
    const problem = checkPassword(a.password, link.email);
    if (problem) return no(problem);
    let userId = link.userId;
    if (link.kind === "invitation") {
      if (await credentialOf(ctx, link.email)) return no("Un accès existe déjà pour cette adresse. Connectez-vous.");
      const name = cleanName(a.name ?? link.name ?? "");
      if (!name) return no("Indiquez votre nom.");
      userId = await ctx.db.insert("users", { name, email: link.email, role: link.role ?? "equipe" });
      await ctx.db.insert("credentials", { userId, email: link.email, ...(await hashSecret(a.password)) });
    } else {
      const cred = await credentialOf(ctx, link.email);
      const user = userId ? await ctx.db.get(userId) : null;
      if (!cred || !userId || !user) return no("Ce lien ne fonctionne plus. Demandez-en un nouveau.");
      if (user.disabledAt !== undefined) return no("Cet accès a été désactivé.");
      await ctx.db.patch(cred._id, { ...(await hashSecret(a.password)), failedAttempts: undefined });
      await revokeAll(ctx, userId);
      await revokeLinks(ctx, link.email);
    }
    await ctx.db.patch(link._id, { usedAt: Date.now() });
    return { ok: true, session: await openSession(ctx, userId, a.device) };
  },
});

// ------------------------------------------------------------------------------------------------ une fois connecté

export const me = query({ args: {}, handler: async (ctx) => ({ _id: ctx.user._id, name: ctx.user.name, email: ctx.user.email, role: ctx.user.role, largeText: ctx.user.largeText ?? false }) });

export const updateMe = mutation({
  args: { name: v.optional(v.string()), largeText: v.optional(v.boolean()) },
  undo: false,
  handler: async (ctx, a) => {
    if (a.name !== undefined) {
      const name = cleanName(a.name);
      if (!name) throw fail("Indiquez votre nom.");
      await ctx.db.patch(ctx.user._id, { name });
    }
    if (a.largeText !== undefined) await ctx.db.patch(ctx.user._id, { largeText: a.largeText });
    return null;
  },
});

export const changePassword = mutation({
  args: { current: v.string(), next: v.string() },
  undo: false,
  handler: async (ctx, a): Promise<{ error: string | null }> => {
    const cred = await ctx.db.query("credentials").withIndex("by_user", (q) => q.eq("userId", ctx.user._id)).unique();
    if (!cred) throw fail("Cet accès n'a pas de mot de passe.");
    const now = Date.now();
    if (tooManyFailures(cred.failedAttempts, now)) return { error: "Trop d'essais. Attendez quinze minutes." };
    if (!(await verifySecret(a.current, cred))) {
      await ctx.db.patch(cred._id, { failedAttempts: [...recent(cred.failedAttempts, now, FAILED_WINDOW_MS), now] });
      return { error: "Le mot de passe actuel n'est pas le bon." };
    }
    const problem = checkPassword(a.next, cred.email);
    if (problem) return { error: problem };
    await ctx.db.patch(cred._id, { ...(await hashSecret(a.next)), failedAttempts: undefined });
    const identity = await ctx.auth.getUserIdentity();
    await revokeAll(ctx, ctx.user._id, String(identity?.sid));
    await revokeLinks(ctx, cred.email);
    return { error: null };
  },
});

/** Les appareils connectés de la personne elle-même. */
export const devices = query({
  args: {},
  handler: async (ctx) => {
    const sid = (await ctx.auth.getUserIdentity())?.sid;
    const now = Date.now();
    const live = (await ctx.db.query("authSessions").withIndex("by_user", (q) => q.eq("userId", ctx.user._id)).collect()).filter((s) => s.revokedAt === undefined && s.expiresAt > now);
    return live.map((s) => ({ _id: s._id, device: s.device ?? "", lastUsedAt: s.lastUsedAt, createdAt: s.createdAt, current: s._id === sid })).sort((a, b) => Number(b.current) - Number(a.current) || b.lastUsedAt - a.lastUsedAt);
  },
});

/** Déconnecte un autre appareil, ou tous les autres si `id` manque. */
export const disconnect = mutation({
  args: { id: v.optional(v.id("authSessions")) },
  undo: false,
  handler: async (ctx, { id }) => {
    const sid = String((await ctx.auth.getUserIdentity())?.sid);
    if (id === undefined) {
      await revokeAll(ctx, ctx.user._id, sid);
      return null;
    }
    const s = await ctx.db.get(id);
    if (!s || s.userId !== ctx.user._id) throw fail("Cet appareil n'est plus connecté.");
    if (s._id === sid) throw fail("Pour quitter cet appareil, choisissez « Se déconnecter » dans le menu.");
    if (s.revokedAt === undefined) await ctx.db.patch(id, { revokedAt: Date.now() });
    return null;
  },
});

export const team = query({
  args: {},
  handler: async (ctx) => {
    requireAdmin(ctx.user);
    const users = await ctx.db.query("users").collect();
    const now = Date.now();
    const invitations = (await ctx.db.query("authLinks").collect()).filter((l) => l.kind === "invitation" && l.usedAt === undefined && l.expiresAt > now);
    return { users: users.map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role, disabled: u.disabledAt !== undefined })), invitations: invitations.map((l) => ({ _id: l._id, email: l.email, name: l.name ?? "", role: l.role ?? "equipe", expiresAt: l.expiresAt })) };
  },
});

/** Rend le lien d'invitation : il est envoyé par message, et peut aussi être copié. */
export const invite = mutation({
  args: { email: v.string(), name: v.string(), role: v.union(v.literal("admin"), v.literal("equipe")) },
  undo: false,
  handler: async (ctx, a): Promise<{ url: string }> => {
    requireAdmin(ctx.user);
    const email = normalizeEmail(a.email);
    const name = cleanName(a.name);
    if (!email) throw fail("Cette adresse e-mail n'est pas valide.");
    if (!name) throw fail("Indiquez le nom de la personne.");
    if (await credentialOf(ctx, email)) throw fail("Cette personne a déjà un accès.");
    for (const old of await ctx.db.query("authLinks").withIndex("by_email", (q) => q.eq("email", email)).collect()) if (old.kind === "invitation") await ctx.db.delete(old._id);
    const secret = newSecretToken();
    await ctx.db.insert("authLinks", { kind: "invitation", tokenHash: await sha256Hex(secret), email, name, role: a.role, expiresAt: Date.now() + INVITE_MS });
    const url = `${process.env.APP_URL ?? ""}/mot-de-passe#${secret}`;
    await queueEmail(ctx, { to: email, toName: name, kind: "acces", subject: "Votre accès au hub Aïssa Events", body: `Bonjour ${name},\n\n${ctx.user.name} vous ouvre un accès au hub Aïssa Events. Choisissez votre mot de passe avec le lien ci-dessous. Il fonctionne pendant sept jours.`, action: { label: "Créer mon accès", url }, now: true });
    return { url };
  },
});

/** Nouveau mot de passe d'un membre de l'équipe : le lien se copie et se remet en main propre, même sans messagerie. */
export const memberLink = mutation({
  args: { userId: v.id("users") },
  undo: false,
  handler: async (ctx, { userId }): Promise<{ url: string }> => {
    requireAdmin(ctx.user);
    if (userId === ctx.user._id) throw fail("Changez votre mot de passe dans « Mon compte ».");
    const user = await ctx.db.get(userId);
    const cred = user ? await ctx.db.query("credentials").withIndex("by_user", (q) => q.eq("userId", userId)).unique() : null;
    if (!user || !cred) throw fail("Cet accès n'existe plus.");
    if (user.disabledAt !== undefined) throw fail("Réactivez cet accès avant de donner un nouveau lien.");
    await revokeLinks(ctx, cred.email);
    return { url: await resetLink(ctx, cred) };
  },
});

export const cancelInvite = mutation({
  args: { id: v.id("authLinks") },
  undo: false,
  handler: async (ctx, { id }) => {
    requireAdmin(ctx.user);
    const link = await ctx.db.get(id);
    if (link?.kind === "invitation") await ctx.db.delete(id);
    return null;
  },
});

export const setAccess = mutation({
  args: { userId: v.id("users"), disabled: v.optional(v.boolean()), role: v.optional(v.union(v.literal("admin"), v.literal("equipe"))) },
  undo: false,
  handler: async (ctx, a) => {
    requireAdmin(ctx.user);
    if (a.userId === ctx.user._id) throw fail("Vous ne pouvez pas modifier votre propre accès.");
    const user = await ctx.db.get(a.userId);
    if (!user) throw fail("Cet accès n'existe plus.");
    if (a.role) await ctx.db.patch(a.userId, { role: a.role });
    // ses actions d'avant ne s'annulent plus avec ses nouveaux droits
    if (a.role !== undefined || a.disabled) for (const u of await ctx.db.query("undos").collect()) if (u.userId === a.userId) await ctx.db.delete(u._id);
    if (a.disabled !== undefined) {
      await ctx.db.patch(a.userId, { disabledAt: a.disabled ? Date.now() : undefined });
      if (a.disabled) {
        await revokeAll(ctx, a.userId);
        await revokeLinks(ctx, user.email);
      }
    }
    return null;
  },
});

// ------------------------------------------------------------------------------------------------ interne

export const me_ = internalQuery({ args: {}, handler: (ctx) => currentUser(ctx) });
export const key_ = internalQuery({ args: {}, handler: (ctx) => ctx.db.query("signingKeys").order("desc").first() });
export const keys_ = internalQuery({ args: {}, handler: (ctx) => ctx.db.query("signingKeys").collect() });
export const addKey_ = internalMutation({
  args: { kid: v.string(), privatePkcs8: v.string(), publicJwk: v.string() },
  handler: async (ctx, a): Promise<Doc<"signingKeys">> => {
    const had = await ctx.db.query("signingKeys").order("desc").first();
    if (had) return had;
    return (await ctx.db.get(await ctx.db.insert("signingKeys", { ...a, createdAt: Date.now() })))!;
  },
});
export const touch_ = internalMutation({
  args: { session: v.string() },
  handler: async (ctx, { session }) => {
    const s = await sessionOf(ctx, session);
    const user = s ? await ctx.db.get(s.userId) : null;
    if (!s || !user || user.disabledAt !== undefined) return null;
    const now = Date.now();
    if (now - s.lastUsedAt > TOUCH_MS) await ctx.db.patch(s._id, { lastUsedAt: now, expiresAt: now + SESSION_MS });
    return { userId: s.userId, sid: s._id };
  },
});
