"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { isDay, longDay } from "@shared/dates";
import type { Line } from "./lines";

interface When { date: string; startTime?: string; endTime?: string; venue: "espace" | "exterieur" }

/** Ce qui occupe la date choisie. Pendant une nouvelle lecture, l'ancien résultat ne reste que si la date n'a pas bougé. */
export function useAvailability(w: When, lines: readonly Line[], except: Id<"events"> | undefined) {
  const live = useQuery(api.quotes.availability, isDay(w.date) ? { date: w.date, startTime: w.startTime || undefined, endTime: w.endTime || undefined, venue: w.venue, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })), except } : "skip");
  const key = [w.date, w.startTime, w.endTime, w.venue].join("|");
  const [kept, setKept] = useState<{ key: string; live: NonNullable<typeof live> } | null>(null);
  if (live && (kept?.live !== live || kept.key !== key)) setKept({ key, live });
  return live ?? (kept?.key === key ? kept.live : undefined);
}
export type Availability = ReturnType<typeof useAvailability>;

/** Réponse immédiate sous le champ date. */
export function DateNote({ when, today, free }: { when: When; today: string; free: Availability }) {
  if (!isDay(when.date)) return null;
  const [tone, text] =
    when.date < today ? ["text-tone-copper", "Cette date est passée."]
    : when.venue === "exterieur" ? ["text-muted-foreground", longDay(when.date)]
    : !free ? ["text-muted-foreground", null]
    : free.confirmed.length ? ["text-tone-copper", `Déjà pris : ${free.confirmed.join(", ")}.`]
    : free.options.length ? ["text-tone-amber", `Déjà en option : ${free.options.join(", ")}.`]
    : ["text-tone-green", `Espace Events libre, ${longDay(when.date)}.`];
  return <p role="status" className={cn("flex min-h-5 items-center gap-2", tone)}>{text ?? <><Spinner className="size-3.5" aria-hidden role="presentation" />Vérification de la date</>}</p>;
}
