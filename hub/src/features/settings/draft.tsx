"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ActionButton } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Dit à l'écran qu'une saisie n'est pas enregistrée : il demande alors confirmation avant de quitter la section. */
export const DirtyContext = createContext<(dirty: boolean) => void>(() => {});

/** La saisie en cours par-dessus ce qui est enregistré. Tant que rien n'est modifié, l'écran suit le hub en direct. */
export function useDraft<T>(saved: T) {
  const [draft, setDraft] = useState<T | null>(null);
  const report = useContext(DirtyContext);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => {
    report(dirty);
    return () => report(false);
  }, [dirty, report]);
  return { value: draft ?? saved, set: setDraft, dirty, reset: () => setDraft(null) };
}

/** Enregistrer, toujours à portée de main dans une longue section. */
export function SaveBar({ dirty, pending, onReset, children }: { dirty: boolean; pending: boolean; onReset: () => void; children?: ReactNode }) {
  return (
    <div className={cn("-mx-1 flex flex-wrap items-center justify-end gap-2 px-1 py-3", dirty && "sticky bottom-0 z-10 bg-background/95 backdrop-blur-sm")}>
      {children ? <div className="mr-auto">{children}</div> : null}
      {dirty ? <Button type="button" variant="ghost" disabled={pending} onClick={onReset}>Annuler les modifications</Button> : null}
      <ActionButton type="submit" pending={pending} disabled={!dirty}>Enregistrer</ActionButton>
    </div>
  );
}
