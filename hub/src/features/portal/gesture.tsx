"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useConvex } from "convex/react";
import type { FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { useConnected } from "@/lib/connection";

/** Le lien secret, et le mode aperçu : tout se lit, rien ne s'enregistre. */
export const PortalContext = createContext<{ token: string; readOnly: boolean }>({ token: "", readOnly: true });
export const usePortal = () => useContext(PortalContext);

const watchNetwork = (done: () => void) => {
  window.addEventListener("online", done);
  window.addEventListener("offline", done);
  return () => {
    window.removeEventListener("online", done);
    window.removeEventListener("offline", done);
  };
};
/** L'appareil dit tout de suite qu'il n'a plus de réseau ; la connexion au serveur, elle, met parfois une minute à tomber. */
export const useOnline = (): boolean => {
  const device = useSyncExternalStore(watchNetwork, () => navigator.onLine, () => true);
  return useConnected() && device;
};

const SLOW_MS = 5000;
const OFFLINE = "Pas de connexion internet. Rien n'est parti : réessayez quand le réseau revient.";
const messageOf = (e: unknown): string => (e instanceof ConvexError && typeof e.data === "string" ? e.data : e instanceof UploadError ? e.message : "Cela n'a pas fonctionné. Vérifiez votre connexion internet, puis réessayez.");
/** Une erreur d'envoi de fichier déjà écrite pour la personne. */
export class UploadError extends Error {}

/**
 * Un geste du client. `useSave` ne convient pas ici : il propose « Annuler » à une personne connectée. L'erreur s'affiche près du bouton
 * (`GestureNote`), et un second clic pendant l'envoi ne fait rien.
 */
export function useGesture() {
  const { token, readOnly } = usePortal();
  const convex = useConvex();
  const online = useOnline();
  const [pending, setPending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);

  /** Rend vrai si le geste est enregistré. */
  const attempt = useCallback(
    async (work: () => Promise<unknown>, message: string): Promise<boolean> => {
      if (busy.current) return false;
      if (readOnly) {
        toast("Aperçu : rien n'est enregistré.");
        return false;
      }
      if (!online) {
        setError(OFFLINE);
        return false;
      }
      busy.current = true;
      setError(null);
      setPending(true);
      try {
        await work();
        toast.success(message, { duration: 7000 });
        return true;
      } catch (e) {
        setError(messageOf(e));
        return false;
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [readOnly, online],
  );
  const run = useCallback(
    <A extends { token: string }>(ref: FunctionReference<"mutation", "public", A, unknown>, args: Omit<A, "token">, message: string) => attempt(() => convex.mutation(ref as never, { token, ...args } as never), message),
    [attempt, convex, token],
  );
  return { run, attempt, pending, slow, error, clearError: () => setError(null) };
}

export function GestureNote({ g }: { g: Pick<ReturnType<typeof useGesture>, "slow" | "error"> }) {
  return (
    <>
      <p role="alert" className="text-destructive empty:hidden">{g.error}</p>
      <p role="status" className="text-muted-foreground empty:hidden">{g.slow ? "La connexion est lente. Gardez cette page ouverte, votre réponse part dès que possible." : null}</p>
    </>
  );
}
