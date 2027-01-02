/** Compteurs du menu et recherche générale. */
import { v } from "convex/values";
import { query } from "./lib/functions";
import { catalogMap, todayParis } from "./model/core";
import { shortages } from "./model/dossier";

export const counts = query({
  args: {},
  handler: async (ctx) => {
    const today = todayParis();
    const [fresh, toSend, upcoming, stock, rentals, items] = await Promise.all([
      ctx.db.query("requests").withIndex("by_status", (q) => q.eq("status", "nouveau")).collect(),
      ctx.db.query("orders").withIndex("by_status", (q) => q.eq("status", "a_envoyer")).collect(),
      ctx.db.query("events").withIndex("by_status", (q) => q.eq("status", "confirme").gte("date", today)).collect(),
      ctx.db.query("stockItems").collect(),
      ctx.db.query("orders").collect(),
      catalogMap(ctx),
    ]);
    return { demandes: fresh.filter((r) => !r.archivedAt).length, achats: toSend.length, materiel: shortages(upcoming, stock, rentals.filter((o) => o.rental), items).length };
  },
});

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export type Found = { kind: "Client" | "Demande" | "Événement" | "Devis" | "Facture" | "Prestation" | "Prestataire"; label: string; detail: string; href: string };

/** Recherche dans tout le hub. Les mots peuvent être dans le désordre, sans accent. */
export const search = query({
  args: { term: v.string() },
  handler: async (ctx, { term }): Promise<Found[]> => {
    const words = plain(term.trim().slice(0, 80)).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hit = (...f: (string | undefined)[]) => {
      const hay = plain(f.filter(Boolean).join(" "));
      return words.every((w) => hay.includes(w));
    };
    const [clients, requests, events, quotes, invoices, items, vendors] = await Promise.all([ctx.db.query("clients").collect(), ctx.db.query("requests").collect(), ctx.db.query("events").collect(), ctx.db.query("quotes").collect(), ctx.db.query("invoices").collect(), ctx.db.query("catalogItems").collect(), ctx.db.query("vendors").collect()]);
    const name = new Map(clients.map((c) => [c._id as string, c.name]));
    const out: Found[] = [];
    for (const e of events) if (hit(e.name, name.get(e.clientId ?? ""), e.type)) out.push({ kind: "Événement", label: e.name, detail: e.date, href: `/evenements/${e._id}` });
    for (const c of clients) if (!c.archivedAt && hit(c.name, c.email, c.phone, c.contactName)) out.push({ kind: "Client", label: c.name, detail: c.phone ?? c.email ?? "", href: `/clients?fiche=${c._id}` });
    for (const r of requests) if (!r.archivedAt && hit(r.name, r.company, r.email, r.phone, r.eventType)) out.push({ kind: "Demande", label: r.name, detail: r.eventType, href: `/demandes?fiche=${r._id}` });
    for (const q of quotes) if (hit(q.number, q.eventName, name.get(q.clientId))) out.push({ kind: "Devis", label: q.number, detail: q.eventName, href: `/devis?fiche=${q._id}` });
    for (const i of invoices) if (i.number && hit(i.number, i.label, name.get(i.clientId))) out.push({ kind: "Facture", label: i.number, detail: i.label, href: `/devis?vue=factures&fiche=${i._id}` });
    for (const i of items) if (!i.archivedAt && !i.internal && hit(i.name, i.category)) out.push({ kind: "Prestation", label: i.name, detail: i.category, href: `/catalogue?fiche=${i._id}` });
    for (const p of vendors) if (!p.archivedAt && hit(p.name, p.trade, p.contactName, p.phone)) out.push({ kind: "Prestataire", label: p.name, detail: p.trade, href: `/prestataires/${p._id}` });
    return out.slice(0, 24);
  },
});
