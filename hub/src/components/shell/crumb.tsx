"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const Ctx = createContext<{ label: string; set: (s: string) => void }>({ label: "", set: () => undefined });
export function CrumbProvider({ children }: { children: ReactNode }) {
  const [label, set] = useState("");
  return <Ctx.Provider value={useMemo(() => ({ label, set }), [label])}>{children}</Ctx.Provider>;
}
export const useCrumbLabel = (): string => useContext(Ctx).label;
/** Nom de la fiche ouverte, affiché en haut après la rubrique : « Événements, Henné de Salma ». */
export function Crumb({ label }: { label: string }) {
  const { set } = useContext(Ctx);
  useEffect(() => {
    set(label);
    return () => set("");
  }, [label, set]);
  return null;
}
