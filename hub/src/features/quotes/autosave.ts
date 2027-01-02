"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/save";

export type SaveState = "rien" | "attente" | "modifie" | "envoi" | "enregistre" | "erreur";

/**
 * Enregistre tout seul, une écriture à la fois, peu après la dernière frappe. `ready` faux : rien ne part encore (client à choisir).
 * Quitter la page écrit ce qui reste ; fermer l'onglet avec un travail non enregistré demande confirmation.
 */
export function useAutosave<T>(value: T, { ready, save }: { ready: boolean; save: (v: T) => Promise<void> }) {
  const text = JSON.stringify(value);
  const [saved, setSaved] = useState({ text, times: 0 });
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<{ text: string; message: string } | null>(null);
  const live = useRef({ value, text, ready, save, saved: text });
  const stopped = useRef(false);
  const flight = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    Object.assign(live.current, { value, text, ready, save });
  });

  const write = useCallback((): Promise<boolean> => {
    const sent = live.current.text;
    const job = (async () => {
      setSending(true);
      try {
        await live.current.save(live.current.value);
        live.current.saved = sent;
        setSaved((s) => ({ text: sent, times: s.times + 1 }));
        setFailed(null);
        return true;
      } catch (e) {
        setFailed({ text: sent, message: errorText(e) });
        return false;
      } finally {
        flight.current = null;
        setSending(false);
      }
    })();
    flight.current = job;
    return job;
  }, []);

  /** Écrit tout de suite ce qui reste. `force` : même si rien n'a changé (première création). Rend faux si l'écriture a échoué. */
  const flush = useCallback(
    async (force = false): Promise<boolean> => {
      if (stopped.current) return true;
      while (flight.current) await flight.current;
      if (!force && live.current.text === live.current.saved) return true;
      return live.current.ready ? write() : false;
    },
    [write],
  );

  /** Suspend les écritures avant d'effacer le brouillon : sinon, quitter la page le recréerait. */
  const stop = useCallback((on: boolean) => {
    stopped.current = on;
  }, []);

  const dirty = text !== saved.text;
  const stuck = failed?.text === text;
  useEffect(() => {
    if (!dirty || !ready || sending || stuck) return;
    const timer = setTimeout(() => void flush(), 700);
    return () => clearTimeout(timer);
  }, [dirty, ready, sending, stuck, text, flush]);

  useEffect(() => {
    if (!dirty && !sending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, sending]);
  useEffect(() => () => void flush(), [flush]);

  const state: SaveState = sending ? "envoi" : stuck ? "erreur" : dirty ? (ready ? "modifie" : "attente") : saved.times ? "enregistre" : "rien";
  return { state, error: stuck ? failed.message : null, dirty, flush, stop };
}
