/** Réglages du hub. Réservés à la personne qui administre : le garde `admin` refuse les autres. Un réglage ne change que les prochains devis. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { DEFAULT_CHECKLIST, DEFAULT_CLAUSES, DEFAULT_RUN } from "../shared/defaults";
import { isTime } from "../shared/dates";
import { bicProblem, clauseProblem, companyProblems, formatIban, formatPhone, formatSiret, formatVat } from "../shared/identity";
import { fail, mutation, query, requireAdmin, type UserMutationCtx } from "./lib/functions";
import { normalizeEmail } from "./lib/authCore";
import { clean, money } from "./model/core";
import { mailReady, queueEmail } from "./model/mail";
import { settingsOf, type SettingsDoc } from "./model/settings";
import { vChecklistStep, vClause, vRunStep } from "./schema";
import { siteReady } from "./model/connections";

async function save(ctx: UserMutationCtx, patch: Partial<SettingsDoc>): Promise<null> {
  requireAdmin(ctx.user);
  const row = await ctx.db.query("settings").first();
  if (row) await ctx.db.patch(row._id, patch);
  else await ctx.db.insert("settings", { ...(await settingsOf(ctx)), ...patch });
  return null;
}
/** Un nombre entier saisi, entre deux bornes. */
function whole(n: number, min: number, max: number, what: string): number {
  if (!Number.isInteger(n) || n < min || n > max) throw fail(`${what} : indiquez un nombre entier entre ${min} et ${max}.`);
  return n;
}

export const get = query({
  args: {},
  handler: async (ctx): Promise<SettingsDoc> => {
    requireAdmin(ctx.user);
    return settingsOf(ctx);
  },
});

const text = v.string();
export const saveCompany = mutation({
  args: { companyName: text, ownerName: text, address: text, postalCode: text, city: text, siret: text, vatNumber: text, legalForm: text, email: text, phone: text, website: text, iban: text, bic: text },
  handler: async (ctx, a) => {
    requireAdmin(ctx.user);
    const problem = Object.values(companyProblems(a, await settingsOf(ctx)))[0];
    if (problem) throw fail(problem);
    return save(ctx, {
      companyName: clean(a.companyName, 120), ownerName: clean(a.ownerName, 60), address: clean(a.address), postalCode: clean(a.postalCode, 10), city: clean(a.city, 80), legalForm: clean(a.legalForm, 120),
      siret: clean(formatSiret(a.siret), 20), vatNumber: clean(formatVat(a.vatNumber), 20), email: normalizeEmail(a.email) ?? clean(a.email), phone: clean(formatPhone(a.phone), 30), website: clean(a.website),
      iban: clean(formatIban(a.iban), 50), bic: bicProblem(a.bic) ? clean(a.bic, 20) : clean(a.bic.replace(/\s/g, "").toUpperCase(), 11),
    });
  },
});

export const VAT_RATES = [2000, 1000, 550] as const;
export const saveTerms = mutation({
  args: { depositPct: v.number(), balanceDays: v.number(), quoteValidityDays: v.number(), cautionCents: v.number(), extraHourCents: v.number(), capacity: v.number(), vatMode: v.union(v.literal("assujetti"), v.literal("franchise")), vatRateBp: v.number() },
  handler: async (ctx, a) => {
    requireAdmin(ctx.user);
    if (!VAT_RATES.some((r) => r === a.vatRateBp)) throw fail("Choisissez un taux de TVA dans la liste.");
    return save(ctx, {
      depositPct: whole(a.depositPct, 0, 100, "Acompte"), balanceDays: whole(a.balanceDays, 0, 180, "Délai du solde"), quoteValidityDays: whole(a.quoteValidityDays, 1, 365, "Validité du devis"),
      cautionCents: money(a.cautionCents, "La caution"), extraHourCents: money(a.extraHourCents, "Le prix de l'heure supplémentaire"), capacity: whole(a.capacity, 1, 5000, "Capacité"), vatMode: a.vatMode, vatRateBp: a.vatRateBp,
    });
  },
});

/** Les articles protégés gardent leur texte ; les autres se modifient, s'ajoutent et se retirent. */
export const saveClauses = mutation({
  args: { clauses: v.array(vClause) },
  handler: async (ctx, { clauses }) => {
    requireAdmin(ctx.user);
    const fixed = (await settingsOf(ctx)).clauses.filter((c) => c.fixed);
    const sent = clauses.filter((c) => c.fixed);
    if (sent.length !== fixed.length || fixed.some((f) => !sent.some((c) => c.key === f.key && c.title === f.title && c.body === f.body))) throw fail("Les articles protégés ne se modifient pas.");
    if (clauses.length > 40) throw fail("Un contrat compte 40 articles au plus.");
    if (new Set(clauses.map((c) => c.key)).size !== clauses.length) throw fail("Deux articles se confondent. Rechargez la page.");
    const next = clauses.map((c) => (c.fixed ? c : { key: clean(c.key, 40), fixed: false, title: clean(c.title, 120), body: clean(c.body, 4000) }));
    for (const c of next) {
      if (!c.title || !c.body) throw fail("Chaque article a besoin d'un titre et d'un texte.");
      const problem = clauseProblem(c.body);
      if (problem) throw fail(`${c.title} : ${problem}`);
    }
    return save(ctx, { clauses: next, contractReviewedAt: Date.now() });
  },
});
export const resetClauses = mutation({ args: {}, handler: (ctx) => save(ctx, { clauses: DEFAULT_CLAUSES }) });
export const reviewContract = mutation({ args: {}, handler: (ctx) => save(ctx, { contractReviewedAt: Date.now() }) });

const uniqueKeys = (rows: readonly { key: string }[]): boolean => new Set(rows.map((r) => r.key)).size === rows.length;
export const saveChecklist = mutation({
  args: { steps: v.array(vChecklistStep) },
  handler: async (ctx, { steps }) => {
    if (steps.length > 60 || !uniqueKeys(steps)) throw fail("Cette liste n'est pas valable. Rechargez la page.");
    return save(ctx, {
      checklist: steps.map((s) => {
        const label = clean(s.label, 120);
        if (!label) throw fail("Chaque étape a besoin d'un nom.");
        return { key: clean(s.key, 40), label, offsetDays: whole(s.offsetDays, -730, 365, label), who: clean(s.who, 60) || "Aïssa" };
      }),
    });
  },
});
export const saveRun = mutation({
  args: { steps: v.array(vRunStep) },
  handler: async (ctx, { steps }) => {
    if (steps.length > 60) throw fail("Un déroulé compte 60 moments au plus.");
    return save(ctx, {
      run: steps.map((s) => {
        const label = clean(s.label, 120);
        if (!label) throw fail("Chaque moment a besoin d'un nom.");
        if (!isTime(s.time)) throw fail(`${label} : indiquez une heure.`);
        return { time: s.time, label, who: clean(s.who, 60) || "Aïssa", key: s.key };
      }),
    });
  },
});
export const resetPreparation = mutation({ args: { what: v.union(v.literal("checklist"), v.literal("run")) }, handler: (ctx, { what }) => save(ctx, what === "checklist" ? { checklist: DEFAULT_CHECKLIST } : { run: DEFAULT_RUN }) });

export const saveFixedCosts = mutation({
  args: { costs: v.array(v.object({ label: v.string(), monthlyCents: v.number() })) },
  handler: async (ctx, { costs }) => {
    if (costs.length > 40) throw fail("Regroupez vos charges : 40 lignes au plus.");
    return save(ctx, {
      fixedCosts: costs.map((c) => {
        const label = clean(c.label, 80);
        if (!label) throw fail("Chaque charge a besoin d'un nom.");
        return { label, monthlyCents: money(c.monthlyCents, `Le montant de « ${label} »`) };
      }),
    });
  },
});

export const showGuide = mutation({ args: { show: v.boolean() }, handler: (ctx, { show }) => save(ctx, { guideHiddenAt: show ? undefined : Date.now() }) });

// ------------------------------------------------------------------------------------------------ connexions

type LastMail = Pick<Doc<"emails">, "to" | "subject" | "sentAt" | "createdAt" | "error"> | null;
/** L'état réel des connexions. Aucune clé n'est rendue : seulement « branché » ou non. */
export const connections = query({
  args: {},
  handler: async (ctx) => {
    requireAdmin(ctx.user);
    const last = async (status: "envoye" | "echec"): Promise<LastMail> => {
      const m = await ctx.db.query("emails").withIndex("by_status", (q) => q.eq("status", status)).order("desc").first();
      return m ? { to: m.to, subject: m.subject, sentAt: m.sentAt, createdAt: m.createdAt, error: m.error } : null;
    };
    const fromSite = (await ctx.db.query("requests").withIndex("by_last").order("desc").take(200)).filter((r) => r.source === "site" || r.source === "entreprise");
    const revision = await ctx.db.query("siteRevisions").withIndex("by_at").order("desc").first();
    return {
      mail: { ready: mailReady(), from: mailReady() ? (process.env.EMAIL_FROM ?? null) : null, missing: [["RESEND_API_KEY", process.env.RESEND_API_KEY], ["EMAIL_FROM", process.env.EMAIL_FROM], ["APP_URL", process.env.APP_URL]].flatMap(([k, set]) => (set ? [] : [k!])), lastSent: await last("envoye"), lastFailed: await last("echec") },
      site: { ...siteReady(), lastRequestAt: fromSite[0]?.receivedAt ?? null, lastPublishAt: revision?.at ?? null },
      guideHidden: (await settingsOf(ctx)).guideHiddenAt !== undefined,
    };
  },
});

/** Un vrai message, envoyé à la personne connectée. */
export const testMail = mutation({
  args: {},
  undo: false,
  handler: async (ctx) => {
    requireAdmin(ctx.user);
    if (!mailReady()) throw fail("La messagerie n'est pas encore branchée.");
    const recent = (await ctx.db.query("emails").order("desc").take(20)).filter((m) => m.kind === "essai" && Date.now() - m.createdAt < 60_000);
    if (recent.length) throw fail("Un message d'essai vient de partir. Patientez une minute avant d'en demander un autre.");
    return queueEmail(ctx, { to: ctx.user.email, toName: ctx.user.name, kind: "essai", subject: "Message d'essai du hub", body: `Bonjour ${ctx.user.name},\n\nVotre hub envoie bien les messages. Rien d'autre à faire.`, now: true });
  },
});
