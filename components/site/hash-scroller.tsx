"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { hashTargetId } from "@/lib/hash-target";

/** Durée maximale d'attente de la cible (le contenu arrive en streaming). */
const WAIT_FOR_TARGET_MS = 4000;
/** Réalignements après la première arrivée (polices, images : la mise en page bouge). */
const REALIGN_DELAYS_MS = [400, 1200];
const USER_INPUT_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * Fait défiler vers `#ancre` à l'ouverture directe d'une URL (INT-006, SEN-104).
 *
 * Le contenu des pages arrive en streaming (Suspense) : le navigateur cherche la cible
 * du fragment avant qu'elle existe, ne réessaie pas, et la page reste en haut. Ce composant
 * attend que l'élément apparaisse, défile jusqu'à lui, puis réaligne brièvement si la mise
 * en page bouge. Il s'arrête dès que le visiteur défile ou touche la page.
 */
export function HashScroller() {
  const pathname = usePathname();

  useEffect(() => {
    const id = hashTargetId(window.location.hash);
    if (!id) return;

    const timers: number[] = [];
    let stopped = false;

    const stop = () => {
      stopped = true;
      timers.forEach((t) => window.clearTimeout(t));
      USER_INPUT_EVENTS.forEach((e) => window.removeEventListener(e, stop));
    };
    USER_INPUT_EVENTS.forEach((e) =>
      window.addEventListener(e, stop, { passive: true }),
    );

    const align = () => {
      const el = document.getElementById(id);
      if (!el || stopped) return false;
      el.scrollIntoView({ block: "start" });
      return true;
    };

    const startedAt = performance.now();
    const waitForTarget = () => {
      if (stopped) return;
      if (align()) {
        REALIGN_DELAYS_MS.forEach((delay) =>
          timers.push(window.setTimeout(align, delay)),
        );
        timers.push(window.setTimeout(stop, REALIGN_DELAYS_MS.at(-1)! + 100));
        return;
      }
      if (performance.now() - startedAt < WAIT_FOR_TARGET_MS) {
        timers.push(window.setTimeout(waitForTarget, 100));
      } else {
        stop();
      }
    };
    waitForTarget();

    return stop;
  }, [pathname]);

  return null;
}
