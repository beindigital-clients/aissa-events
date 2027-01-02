"use client";

import { useSyncExternalStore } from "react";
import { dayInParis } from "@shared/dates";

const subscribe = (onChange: () => void) => {
  const timer = setInterval(onChange, 30_000);
  return () => clearInterval(timer);
};
/** Le jour de Paris. Change tout seul à minuit : l'application peut rester ouverte plusieurs jours. */
export const useToday = (): string => useSyncExternalStore(subscribe, () => dayInParis(Date.now()), () => dayInParis(Date.now()));
