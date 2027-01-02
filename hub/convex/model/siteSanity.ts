/**
 * Échanges avec Sanity, qui contient les textes et photos du site, et avec le site lui-même. Le jeton d'écriture reste ici, côté
 * serveur. Sur un vrai projet, seule l'adresse officielle de Sanity est appelée ; `SANITY_API_URL` ne sert qu'à l'essai sur cette machine.
 */
import { fail } from "../lib/functions";
import { TYPES } from "./siteFields";
import type { SiteDoc } from "./siteModel";

const API = "v2025-02-19";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/;
const trim = (s: string | undefined): string => (s ?? "").trim().replace(/\/+$/, "");

export interface Link { project: string; dataset: string; token: string; api: string; cdn: string }
/** Les réglages du lien, ou la liste de ceux qui manquent. */
export function siteLink(): { link: Link } | { missing: string[] } {
  const [project, token] = [trim(process.env.SANITY_PROJECT_ID), trim(process.env.SANITY_WRITE_TOKEN)];
  const missing = [...(/^[a-z0-9]+$/.test(project) ? [] : ["SANITY_PROJECT_ID"]), ...(token ? [] : ["SANITY_WRITE_TOKEN"])];
  if (missing.length) return { missing };
  const dataset = /^[a-z0-9_-]+$/.test(trim(process.env.SANITY_DATASET)) ? trim(process.env.SANITY_DATASET) : "production";
  const local = trim(process.env.SANITY_API_URL);
  const base = LOCAL.test(local) ? local : null;
  return { link: { project, dataset, token, api: `${base ?? `https://${project}.api.sanity.io`}/${API}`, cdn: `${base ?? "https://cdn.sanity.io"}/images/${project}/${dataset}` } };
}
export const needLink = (): Link => {
  const l = siteLink();
  if ("missing" in l) throw fail("Votre site n'est pas encore relié au hub.");
  return l.link;
};
export const siteUrl = (): string => {
  const u = trim(process.env.SITE_URL);
  return /^https:\/\//.test(u) || LOCAL.test(u) ? u : "";
};

const DOWN = "Le site ne répond pas pour le moment. Vos modifications préparées sont gardées : réessayez dans quelques minutes.";
const REFUSED = "Le site refuse la connexion du hub : son autorisation a expiré ou ne permet pas d'écrire. Prévenez la personne qui s'occupe de votre site.";

async function call(link: Link, path: string, init: RequestInit): Promise<{ status: number; data: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(`${link.api}${path}`, { ...init, headers: { Authorization: `Bearer ${link.token}`, ...(init.headers as Record<string, string>) }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw fail(DOWN);
  }
  if (res.status === 401 || res.status === 403) throw fail(REFUSED);
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}
const JSON_TYPE = { "Content-Type": "application/json" };

/** Tous les documents que le hub connaît, y compris les brouillons du Studio (`drafts.…`). */
export async function readSite(link: Link): Promise<SiteDoc[]> {
  const { status, data } = await call(link, `/data/query/${link.dataset}?perspective=raw`, { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ query: "*[_type in $types]", params: { types: TYPES } }) });
  if (status !== 200 || !Array.isArray(data.result)) throw fail(DOWN);
  return data.result as SiteDoc[];
}

/** Une seule transaction : tout passe, ou rien. « conflit » : quelqu'un a modifié le site entre la lecture et l'écriture. */
export async function writeSite(link: Link, mutations: unknown[]): Promise<"ok" | "conflit"> {
  const { status, data } = await call(link, `/data/mutate/${link.dataset}?visibility=sync&returnIds=true`, { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ mutations }) });
  if (status === 200) return "ok";
  if (status === 409) return "conflit";
  if (status >= 500) throw fail(DOWN);
  console.error("Sanity a refusé la mise en ligne", status, JSON.stringify(data).slice(0, 2000));
  throw fail("Le site a refusé ces modifications. Rien n'a été changé en ligne. Prévenez la personne qui s'occupe de votre site.");
}

/** Dépose une photo. Elle n'apparaît nulle part tant qu'une page ne l'utilise pas. */
export async function sendImage(link: Link, blob: Blob, type: string): Promise<string> {
  const { status, data } = await call(link, `/assets/images/${link.dataset}`, { method: "POST", headers: { "Content-Type": type }, body: blob });
  const id = (data.document as { _id?: unknown } | undefined)?._id;
  if (status >= 300 || typeof id !== "string") throw fail("La photo n'est pas arrivée sur le site. Réessayez, ou choisissez-en une autre.");
  return id;
}

// ------------------------------------------------------------------------------------------------ le site public

/** Demande au site de relire ses contenus tout de suite. Sans cela, il le fait de lui-même en une minute environ. */
export async function refreshSite(): Promise<boolean> {
  const [url, secret] = [siteUrl(), trim(process.env.SITE_REVALIDATE_SECRET)];
  if (!url || !secret) return false;
  try {
    // sans type de document, le site relit toutes ses pages : un avis ou un pack peut apparaître sur plusieurs d'entre elles
    const res = await fetch(`${url}/api/revalidate`, { method: "POST", headers: { Authorization: `Bearer ${secret}`, ...JSON_TYPE }, body: "{}", signal: AbortSignal.timeout(15_000) });
    return res.ok;
  } catch {
    return false;
  }
}

const squeeze = (s: string): string =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[\s_]+/g, "");
/** Le texte entre les balises, sans celui des scripts et des styles. Sert à comparer, jamais à afficher. */
function pageText(html: string): string {
  const [first, ...parts] = html.split("<");
  let text = first;
  let skip: string | null = null;
  for (const part of parts) {
    const tag = /^\/?[a-z]+/i.exec(part)?.[0].toLowerCase();
    if (skip) {
      if (tag !== `/${skip}`) continue;
      skip = null;
    } else if (tag === "script" || tag === "style") {
      skip = tag;
      continue;
    }
    text += part.slice(part.indexOf(">") + 1);
  }
  return text;
}
/** Le texte se trouve-t-il dans la page ? Les balises et les espaces ne comptent pas : le site découpe ses titres mot par mot. */
export const showsText = (html: string, wanted: string): boolean => squeeze(pageText(html)).includes(squeeze(wanted));

export type Seen = "vu" | "à voir" | "pas encore" | "illisible";
/** Ouvre la page publique et y cherche le nouveau texte. `à voir` : la page répond, sans texte à y chercher. */
export async function checkPage(path: string, wanted: string | null): Promise<Seen> {
  const url = siteUrl();
  if (!url) return "illisible";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500));
    try {
      const res = await fetch(`${url}${path.replace(/#.*$/, "")}`, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return "illisible";
      if (wanted === null) return "à voir";
      if (showsText((await res.text()).slice(0, 5_000_000), wanted)) return "vu";
    } catch {
      return "illisible";
    }
  }
  return "pas encore";
}
