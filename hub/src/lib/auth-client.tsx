"use client";

import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { ConvexHttpClient } from "convex/browser";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { api } from "@convex/_generated/api";
import { getSession, setSession, subscribeSession } from "./auth-store";

const SKEW_MS = 60_000;
/**
 * En essai (`pnpm essai`), une adresse comme http://e3211.localhost:3100 parle aux données du port 3211 : plusieurs essais ou tests
 * tournent ainsi côte à côte sur la même application. Sans effet en production.
 */
const essaiPort = process.env.NEXT_PUBLIC_ESSAI === "1" && typeof window !== "undefined" ? /^e(\d{4,5})\.localhost$/.exec(window.location.hostname)?.[1] : undefined;
export const convexUrl = essaiPort ? `http://127.0.0.1:${essaiPort}` : process.env.NEXT_PUBLIC_CONVEX_URL;

/** Le crochet que Convex appelle pour savoir qui est connecté. Un accès refusé par le serveur efface le jeton gardé. */
function makeUseAuth(url: string) {
  // le jeton se demande par HTTP : tant qu'il n'est pas fourni, la connexion en temps réel reste fermée
  const http = new ConvexHttpClient(url);
  let cached: { jwt: string; expiresAt: number; session: string } | null = null;
  return function useHubAuth() {
    const session = useSyncExternalStore(subscribeSession, getSession, () => null);
    const fetchAccessToken = useCallback(async ({ forceRefreshToken }: { forceRefreshToken: boolean }): Promise<string | null> => {
      const current = getSession();
      if (!current) return null;
      if (!forceRefreshToken && cached?.session === current && cached.expiresAt - Date.now() > SKEW_MS) return cached.jwt;
      try {
        const res = await http.action(api.auth.token, { session: current });
        if (!res) {
          cached = null;
          setSession(null);
          return null;
        }
        cached = { ...res, session: current };
        return res.jwt;
      } catch {
        // réseau coupé : on garde l'accès, Convex réessaiera
        return null;
      }
    }, []);
    return useMemo(() => ({ isLoading: false, isAuthenticated: session !== null, fetchAccessToken }), [session, fetchAccessToken]);
  };
}

export function HubProvider({ url, children }: { url: string; children: ReactNode }) {
  const [{ client, useAuth }] = useState(() => ({ client: new ConvexReactClient(url), useAuth: makeUseAuth(url) }));
  return (
    <ConvexProviderWithAuth client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}

/** `ready` reste faux jusqu'à la première lecture du navigateur : pas de renvoi à la connexion par erreur. */
export function useSession(): { session: string | null; ready: boolean } {
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const ready = useSyncExternalStore(() => () => undefined, () => true, () => false);
  return { session, ready };
}
