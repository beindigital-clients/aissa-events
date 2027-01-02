/** L'accueil : ce qui demande une action aujourd'hui, les prochains événements, les chiffres du mois et les week-ends libres. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { addDays, clockInParis, dayInParis, daysBetween, longDay, monthOf, relativeDay, weekday, type Day } from "../shared/dates";
import { financesOf } from "../shared/finances";
import { INVOICE_KIND, REQUEST_SOURCE, VENDOR_DOC } from "../shared/labels";
import { formatCents } from "../shared/money";
import { companyProblems } from "../shared/identity";
import { loadBooks, marginRows } from "./finances";
import { mutation, query } from "./lib/functions";
import { catalogMap, log, must, todayParis } from "./model/core";
import { siteReady } from "./model/connections";
import { actionsFor, loadDossier, shortages, type Dossier, type NextAction } from "./model/dossier";
import { mailReady } from "./model/mail";
import { settingsOf } from "./model/settings";
import { pendingMails } from "./outboxView";

export type TodoIcon = "demande" | "argent" | "client" | "dossier" | "tache" | "commande" | "materiel" | "document" | "message" | "jour";
export interface Todo {
  id: string;
  icon: TodoIcon;
  tone: "danger" | "warning" | "info" | "success";
  title: string;
  detail: string;
  href: string;
  button: string;
  /** Le bouton coche l'étape sans quitter l'accueil ; le titre mène au dossier. */
  taskId?: Id<"tasks">;
  rank: number;
  on: Day;
}

const ICON: Record<NextAction["kind"], TodoIcon> = { signature: "client", option: "client", modification: "client", invites: "client", facture: "argent", assurance_verifier: "document", assurance_demander: "document", caution_recevoir: "argent", caution_rendre: "argent", etat_sortie: "dossier", bilan: "dossier", tache: "tache", commande: "commande" };
/** L'onglet du dossier où l'action se fait. */
const TAB: Partial<Record<NextAction["kind"], string>> = { signature: "contrat", modification: "prestations", invites: "prestations", assurance_verifier: "lieu", assurance_demander: "lieu", caution_recevoir: "lieu", caution_rendre: "lieu", etat_sortie: "lieu", bilan: "finances" };

export const actionHref = (eventId: string, a: NextAction): string => {
  if (a.invoiceId) return `/devis?vue=factures&fiche=${a.invoiceId}`;
  if (a.orderId) return `/achats?fiche=${a.orderId}`;
  const tab = TAB[a.kind];
  return `/evenements/${eventId}${tab ? `?onglet=${tab}` : ""}`;
};

const of = (name: string): string => (/^[aeiouyhàâéèêëîïôöùûü]/i.test(name) ? `d'${name}` : `de ${name}`);
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function eventTodos(d: Dossier, user: Doc<"users">, today: Day): Todo[] {
  const e = d.event;
  const actions = actionsFor(user, d, today);
  if (!actions.length) return [];
  const late = actions.filter((a) => a.rank === 0);
  const rest = actions.filter((a) => a.rank !== 0);
  const lateText = (a: NextAction): Pick<Todo, "title" | "detail"> | null => {
    const i = a.rank === 0 ? d.invoices.find((x) => x._id === a.invoiceId) : undefined;
    const n = i ? daysBetween(i.dueOn, today) : 0;
    return i && d.client ? { title: `${INVOICE_KIND[i.kind]} ${of(d.client.name)} en retard de ${n} ${n > 1 ? "jours" : "jour"}`, detail: a.detail } : null;
  };
  const one = (a: NextAction): Todo => ({
    id: `${e._id}:${a.kind}:${a.invoiceId ?? a.orderId ?? a.taskId ?? a.amendmentId ?? ""}`, icon: ICON[a.kind], tone: a.rank === 0 ? "danger" : a.rank <= 2 ? "warning" : "info", title: a.title, detail: `${e.name}. ${a.detail}`, ...lateText(a),
    href: actionHref(e._id, a), button: a.taskId ? "C'est fait" : a.kind === "invites" ? "Ajuster" : a.button, taskId: a.taskId as Id<"tasks"> | undefined, rank: a.rank, on: e.date,
  });
  // un événement passé tient en une ligne : tout se termine dans son dossier
  if (e.status === "termine" && rest.length > 1) return [...late.map(one), { ...one(rest[0]), id: `${e._id}:fin`, icon: "dossier", tone: "success", title: `Terminer le dossier : ${e.name}`, detail: rest.map((a, n) => (n ? lower(a.title) : a.title)).join(", "), button: "Ouvrir", taskId: undefined }];
  return actions.map(one);
}

export type DayState = "libre" | "option" | "demande" | "reserve";
export interface WeekendDay { date: Day; state: DayState; label: string; href: string }

export const today = query({
  args: {},
  handler: async (ctx) => {
    const now = todayParis();
    const month = monthOf(now);
    const admin = ctx.user.role === "admin";
    const [books, settings, requests, stock, docs, vendors, items, mails, activity, quotes, tasks] = await Promise.all([
      loadBooks(ctx), settingsOf(ctx), ctx.db.query("requests").withIndex("by_last").order("desc").collect(), ctx.db.query("stockItems").collect(),
      ctx.db.query("vendorDocs").withIndex("by_expiry", (q) => q.gt("expiresOn", "").lte("expiresOn", addDays(now, 30))).collect(), ctx.db.query("vendors").collect(), catalogMap(ctx), pendingMails(ctx, admin),
      ctx.db.query("activity").withIndex("by_at").order("desc").take(admin ? 6 : 40), ctx.db.query("quotes").withIndex("by_status", (q) => q.eq("status", "envoye")).collect(), ctx.db.query("tasks").withIndex("by_due", (q) => q.eq("doneAt", undefined).gt("dueOn", now)).take(300),
    ]);
    const calendar = await ctx.db.query("events").withIndex("by_date", (q) => q.gte("date", now)).collect();
    const upcoming = calendar.filter((e) => e.kind === "evenement" && e.status === "confirme");
    const open = books.events.filter((e) => e.status === "confirme" || (e.status === "annule" && (e.caution.status === "recue" || books.invoices.some((i) => i.eventId === e._id && i.status === "emise"))) || (e.status === "option" && e.date >= now) || (e.status === "termine" && (!e.review || e.caution.status === "recue" || books.invoices.some((i) => i.eventId === e._id && i.status === "emise"))));
    const dossiers = await Promise.all(open.map((e) => loadDossier(ctx, e)));
    const vendorName = new Map(vendors.map((x) => [x._id as string, x.name]));

    // ------------------------------------------------ à faire
    const todos: Todo[] = dossiers.flatMap((d) => eventTodos(d, ctx.user, now));
    const fresh = requests.filter((r) => r.status === "nouveau" && !r.archivedAt);
    for (const r of fresh)
      todos.push({ id: r._id, icon: "demande", tone: "warning", title: `Répondre à ${r.name}`, detail: `${r.eventType}${r.eventDate ? `, ${longDay(r.eventDate, false)}` : ""}. ${REQUEST_SOURCE[r.source]}`, href: `/demandes?fiche=${r._id}`, button: "Répondre", rank: 0.5, on: dayInParis(r.lastMessageAt) });
    // passé minuit, la soirée de la veille est encore en cours
    const clock = clockInParis(Date.now());
    const night = (await ctx.db.query("events").withIndex("by_date", (q) => q.eq("date", addDays(now, -1))).collect()).filter((e) => e.kind === "evenement" && e.startTime && e.endTime && e.endTime <= e.startTime && clock < e.endTime);
    for (const e of [...night, ...calendar]) {
      if ((e.date !== now && !night.includes(e)) || e.status === "annule" || e.kind === "blocage" || e.status === "option") continue;
      todos.push({ id: `${e._id}:jour`, icon: "jour", tone: "info", title: e.kind === "visite" ? e.name : `C'est le jour J : ${e.name}`, detail: e.date !== now ? `Jusqu'à ${Number(e.endTime!.slice(0, 2))} h ${e.endTime!.slice(3)}` : `Aujourd'hui${e.startTime ? ` à ${Number(e.startTime.slice(0, 2))} h ${e.startTime.slice(3)}` : ""}`, href: `/evenements/${e._id}${e.kind === "visite" ? "" : "?onglet=jour"}`, button: "Ouvrir", rank: -1, on: now });
    }
    for (const o of books.orders) {
      const due = o.invoice?.dueOn;
      if (o.status === "facture" && due && due <= addDays(now, 7)) todos.push({ id: `${o._id}:payer`, icon: "argent", tone: due < now ? "danger" : "warning", title: `Payer ${vendorName.get(o.vendorId) ?? "un prestataire"}`, detail: `${formatCents(o.invoice!.cents)} hors taxes, à régler ${due < now ? "depuis" : "avant"} le ${longDay(due, false)}`, href: `/achats?fiche=${o._id}`, button: "Voir", rank: due < now ? 0 : 2, on: due });
      if (o.status === "a_envoyer" && !o.eventId) todos.push({ id: `${o._id}:envoyer`, icon: "commande", tone: "info", title: "Une commande à envoyer", detail: `${vendorName.get(o.vendorId) ?? "Prestataire"}, ${o.title}`, href: `/achats?fiche=${o._id}`, button: "Voir", rank: 3, on: o.neededOn ?? now });
    }
    for (const s of shortages(upcoming, stock, books.orders.filter((o) => o.rental), items)) {
      const left = daysBetween(now, s.date);
      todos.push({ id: `${s.stockItemId}:${s.date}`, icon: "materiel", tone: "warning", title: `Il manque ${s.missing} × ${s.name}`, detail: `${longDay(s.date, false)} : ${s.needed} demandés, ${Math.max(0, s.available)} disponibles`, href: `/materiel?fiche=${s.stockItemId}`, button: "Voir", rank: left <= 21 ? 2 : 4, on: s.date });
    }
    for (const x of docs) {
      const vendor = vendors.find((p) => p._id === x.vendorId);
      if (!vendor || vendor.archivedAt || !x.expiresOn) continue;
      const over = x.expiresOn < now;
      todos.push({ id: x._id, icon: "document", tone: over ? "warning" : "info", title: `${x.label ?? VENDOR_DOC[x.kind]} ${over ? "périmé" : "bientôt périmé"} : ${vendor.name}`, detail: `Valable jusqu'au ${longDay(x.expiresOn)}`, href: `/prestataires/${vendor._id}`, button: "Voir", rank: over ? 2 : 4, on: x.expiresOn });
    }
    if (mails.length) {
      const failed = mails.some((m) => m.status === "echec");
      todos.push({ id: "messages", icon: "message", tone: failed ? "danger" : "warning", title: mails.length > 1 ? `${mails.length} messages ne sont pas partis` : `Le message à ${mails[0].toName ?? mails[0].to} n'est pas parti`, detail: failed ? "La messagerie a refusé l'envoi" : "À envoyer vous-même, le texte est prêt", href: mails.length > 1 ? "/reglages?section=messages" : `/reglages?section=messages&message=${mails[0]._id}`, button: "Voir", rank: 1, on: now });
    }
    todos.sort((a, b) => a.rank - b.rank || a.on.localeCompare(b.on) || a.title.localeCompare(b.title, "fr"));

    // ------------------------------------------------ prochains événements
    const progress = (e: Doc<"events">) => {
      const list = dossiers.find((d) => d.event._id === e._id)?.tasks ?? [];
      return { done: list.filter((t) => t.doneAt !== undefined).length, steps: list.length };
    };
    const next = calendar.filter((e) => e.kind !== "blocage" && (e.status === "confirme" || e.status === "option")).slice(0, 5).map((e) => ({ _id: e._id, kind: e.kind, name: e.name, type: e.type, date: e.date, startTime: e.startTime ?? null, guests: e.guests, venue: e.venue, option: e.status === "option", ...progress(e) }));

    // ------------------------------------------------ chiffres
    const figures = async () => {
      const f = financesOf(books, month, now);
      const margins = (await marginRows(ctx, books, month)).filter((m) => m.counted && m.status !== "annule");
      return { receivedCents: f.receivedCents, toReceiveCents: f.toReceiveCents, lateCents: f.lateCents, marginCents: margins.reduce((a, m) => a + (m.plannedMarginCents ?? 0), 0), salesHtCents: margins.reduce((a, m) => a + m.salesHtCents, 0), events: margins.length };
    };
    const toSign = quotes.filter((q) => q.validUntil >= now);
    const stats = {
      fresh: fresh.length, oldest: fresh.length ? Math.min(...fresh.map((r) => r.lastMessageAt)) : null, quotesCents: toSign.reduce((a, q) => a + q.totalCents, 0), quotes: toSign.length,
      /** Réservé à l'administration, comme la rubrique Finances. */
      finances: admin ? await figures() : null,
    };

    // ------------------------------------------------ week-ends
    const first = weekday(now) === 0 ? addDays(now, -2) : weekday(now) === 6 ? addDays(now, -1) : addDays(now, 5 - weekday(now));
    const asked = requests.filter((r) => !r.archivedAt && r.eventDate && ["nouveau", "repondu", "visite", "devis"].includes(r.status));
    const weekends = Array.from({ length: 12 }, (_, w) => [0, 1, 2].map((n): WeekendDay | null => {
      const date = addDays(first, w * 7 + n);
      if (date < now) return null;
      const here = calendar.filter((e) => e.date === date && e.venue === "espace" && e.kind !== "visite");
      const taken = here.find((e) => e.status === "confirme" || e.status === "termine");
      const option = here.find((e) => e.status === "option");
      const ask = asked.find((r) => r.eventDate === date);
      if (taken) return { date, state: "reserve", label: taken.name, href: taken.kind === "blocage" ? `/evenements?mois=${monthOf(date)}` : `/evenements/${taken._id}` };
      if (option) return { date, state: "option", label: option.name, href: `/evenements/${option._id}` };
      if (ask) return { date, state: "demande", label: `demande de ${ask.name}`, href: `/demandes?fiche=${ask._id}` };
      return { date, state: "libre", label: "", href: `/devis/nouveau?date=${date}` };
    }));

    // ------------------------------------------------ prochaine échéance, quand tout est à jour
    const names = new Map(books.events.map((e) => [e._id as string, e.name]));
    const coming = [
      ...tasks.filter((t) => names.has(t.eventId)).map((t) => ({ on: t.dueOn, what: `${lower(t.label)}, ${names.get(t.eventId)}` })),
      ...books.invoices.filter((i) => i.status === "emise" && i.kind !== "avoir" && i.dueOn > now).map((i) => ({ on: i.dueOn, what: `paiement attendu de ${books.names.get(i.clientId) ?? "votre client"}` })),
      ...calendar.filter((e) => e.date > now && e.status === "confirme" && e.kind !== "blocage").map((e) => ({ on: e.date, what: e.name })),
    ].sort((a, b) => a.on.localeCompare(b.on))[0];

    // ------------------------------------------------ guide de démarrage
    const guide = !admin || settings.guideHiddenAt ? null : [
      { key: "entreprise" as const, done: !!(settings.siret && settings.phone && settings.address && settings.iban) && Object.keys(companyProblems(settings)).length === 0 },
      { key: "contrat" as const, done: settings.contractReviewedAt !== undefined },
      { key: "catalogue" as const, done: [...items.values()].some((i) => !i.internal && !i.archivedAt) },
      { key: "messagerie" as const, done: mailReady() },
      { key: "site" as const, done: siteReady().inbox },
    ];
    return {
      name: ctx.user.name, todos, next, stats, weekends,
      coming: coming ? { when: `${relativeDay(coming.on, now).startsWith("dans") ? `le ${longDay(coming.on, false)}` : relativeDay(coming.on, now)}`, what: coming.what } : null,
      guide: guide?.some((g) => !g.done) ? guide : null,
      activity: activity.filter((x) => admin || x.kind !== "bilan").slice(0, 6).map((x) => ({ _id: x._id, at: x.at, text: x.text, by: x.by, href: x.eventId ? `/evenements/${x.eventId}` : x.quoteId ? `/devis?fiche=${x.quoteId}` : x.requestId ? `/demandes?fiche=${x.requestId}` : x.clientId ? `/clients?fiche=${x.clientId}` : null })),
    };
  },
});

/** Coche une étape de préparation depuis l'accueil. */
export const finishTask = mutation({
  args: { id: v.id("tasks") },
  handler: async (ctx, { id }) => {
    const t = await must(ctx, id, "Cette étape");
    if (t.doneAt !== undefined) return null;
    await ctx.db.patch(id, { doneAt: Date.now() });
    await log(ctx, { kind: "tache", text: `Étape terminée : ${t.label}`, by: "equipe", userId: ctx.user._id, eventId: t.eventId });
    return null;
  },
});
