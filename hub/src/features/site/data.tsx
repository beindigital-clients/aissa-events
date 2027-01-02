"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { FALLBACKS } from "@convex/model/siteFallbacks";
import { collectionOf, isSingleton, PAGES, type SitePage } from "@convex/model/siteFields";
import { docName, fromGoogle, getPath, groupDrafts, imageSize, imageUrl, overlay, plan, type Crop, type SiteDoc } from "@convex/model/siteModel";
import { errorText } from "@/lib/save";
import { cn } from "@/lib/utils";

export type DraftRow = FunctionReturnType<typeof api.site.drafts>[number];
type State = { state: "attente" } | { state: "erreur"; message: string } | { state: "absent"; missing: string[] } | { state: "ok"; docs: SiteDoc[]; cdn: string; url: string };

export interface Site {
  state: State;
  /** Relit le contenu en ligne. Rend `false` si le site ne répond pas ; ce qui était affiché reste à l'écran. */
  reload: () => Promise<boolean>;
  reloading: boolean;
  /** Ce qui est en ligne. */
  live: Map<string, SiteDoc>;
  /** Ce qui sera en ligne, modifications préparées comprises. */
  next: Map<string, SiteDoc>;
  drafts: DraftRow[];
  groups: DraftRow[][];
  /** Brouillons dont le contenu en ligne a changé depuis. */
  stale: Set<string>;
  admin: boolean;
  cdn: string;
  url: string;
}
const Ctx = createContext<Site | null>(null);
export const useSite = (): Site => {
  const s = useContext(Ctx);
  if (!s) throw new Error("SiteProvider absent");
  return s;
};

export function SiteProvider({ children }: { children: ReactNode }) {
  const load = useAction(api.site.load);
  const me = useQuery(api.auth.me, {});
  const rows = useQuery(api.site.drafts, {});
  const [state, setState] = useState<State>({ state: "attente" });
  const [reloading, setReloading] = useState(false);
  const read = useCallback(
    () =>
      load({}).then(
        (r) => {
          setState(r);
          return true;
        },
        (e: unknown) => {
          setState((s) => (s.state === "ok" ? s : { state: "erreur", message: errorText(e) }));
          return false;
        },
      ),
    [load],
  );
  useEffect(() => void read(), [read]);
  const reload = useCallback(async () => {
    setReloading(true);
    const ok = await read();
    setReloading(false);
    return ok;
  }, [read]);

  const value = useMemo<Site>(() => {
    const ok = state.state === "ok" ? state : null;
    const docs = ok?.docs ?? [];
    const drafts = rows ?? [];
    return {
      state: rows === undefined && ok ? { state: "attente" } : state, reload, reloading, drafts, groups: groupDrafts(drafts), admin: me?.role === "admin", cdn: ok?.cdn ?? "", url: ok?.url ?? "",
      live: new Map(docs.map((d) => [d._id, d])), next: overlay(docs, drafts), stale: new Set(ok ? plan(docs, drafts).conflicts : []),
    };
  }, [state, rows, reload, reloading, me]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Le texte que le site affiche quand rien n'est enregistré à cet endroit, s'il est connu. */
export const fallbackOf = (docType: string, path: string): unknown => FALLBACKS[docType]?.[path] ?? null;
export const pageFor = (docType: string): SitePage | undefined => PAGES.find((p) => p.doc === docType || p.collection?.type === docType);
export const countFor = (drafts: readonly DraftRow[], page: SitePage): number => groupDrafts(drafts.filter((d) => pageFor(d.docType)?.slug === page.slug)).length;
export const nameOf = (docs: Map<string, SiteDoc>, id: string): string => {
  const d = docs.get(id);
  return d ? (d._type === "category" ? String(d.title ?? "") : docName(d)) : "Fiche retirée";
};
/** L'adresse publique d'une page ou d'une fiche déjà en ligne. */
export function publicUrl(s: Site, docType: string, docId: string): string | null {
  if (!s.url) return null;
  const c = collectionOf(docType);
  const slug = (s.live.get(docId)?.slug as { current?: string } | undefined)?.current;
  return `${s.url}${c?.url && slug ? `${c.url}${slug}` : (pageFor(docType)?.url ?? "/")}`;
}

/** Les fiches d'une liste, dans l'ordre du site. */
export function listed(docs: Map<string, SiteDoc>, type: string): SiteDoc[] {
  const c = collectionOf(type);
  const n = (d: SiteDoc) => (typeof d.order === "number" ? d.order : Infinity);
  const star = (d: SiteDoc) => Number(d.featured === true);
  const by: Record<string, (a: SiteDoc, b: SiteDoc) => number> = {
    order: (a, b) => (c?.starred ? star(b) - star(a) : 0) || (n(a) === n(b) ? 0 : n(a) - n(b)),
    featured: (a, b) => star(b) - star(a) || String(b.eventDate ?? "").localeCompare(String(a.eventDate ?? "")),
    date: (a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")),
  };
  return [...docs.values()].filter((d) => d._type === type).sort(by[c?.sort ?? "order"]);
}
export const isLocked = fromGoogle;
export const valueAt = (doc: SiteDoc | undefined, docType: string, path: string): unknown => getPath(doc, path) ?? (isSingleton(docType) ? fallbackOf(docType, path) : null);

// ------------------------------------------------------------------------------------------------ photo

export type Photo = { asset?: { _ref?: string }; alt?: string; caption?: string; crop?: Crop } & Record<string, unknown>;
/** Une photo du site dans son cadre choisi. `decorative` : sa description est déjà écrite à côté. */
export function SitePhoto({ photo, width = 600, className, decorative }: { photo: Photo | null | undefined; width?: number; className?: string; decorative?: boolean }) {
  const { cdn } = useSite();
  const [broken, setBroken] = useState<string | null>(null);
  const ref = photo?.asset?._ref;
  const size = ref ? imageSize(ref) : null;
  if (!ref || !size) return null;
  const c = { top: 0, bottom: 0, left: 0, right: 0, ...photo?.crop };
  const [w, h] = [1 - c.left - c.right, 1 - c.top - c.bottom];
  if (broken === ref) return <span className={cn("grid place-items-center rounded-lg bg-muted p-3 text-center text-muted-foreground", className)}>La photo ne s&apos;affiche pas</span>;
  return (
    <span className={cn("relative block overflow-hidden rounded-lg bg-muted", className)} style={{ aspectRatio: `${size.w * w} / ${size.h * h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl(cdn, ref, width)} alt={decorative ? "" : (photo?.alt ?? "")} loading="lazy" onError={() => setBroken(ref)} className="absolute max-w-none" style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-100 * c.left) / w}%`, top: `${(-100 * c.top) / h}%` }} />
    </span>
  );
}
