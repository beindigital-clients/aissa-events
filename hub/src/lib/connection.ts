"use client";

import { useEffect, useState } from "react";
import { useConvexConnectionState } from "convex/react";

/** Faux seulement quand la connexion manque depuis plus de quatre secondes : un changement d'onglet ne fait pas clignoter l'alerte. */
export function useConnected(): boolean {
  const { isWebSocketConnected } = useConvexConnectionState();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLost(!isWebSocketConnected), isWebSocketConnected ? 0 : 4000);
    return () => clearTimeout(timer);
  }, [isWebSocketConnected]);
  return !lost;
}
