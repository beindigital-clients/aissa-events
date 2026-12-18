"use client";

import { useEffect } from "react";
import { a4ZoomFor } from "@/lib/format/page-zoom";

/**
 * Les pages du catalogue ont une largeur fixe de 210 mm (elles servent aussi
 * à l'impression en PDF). Sous cette largeur d'écran, on expose le facteur de
 * réduction dans `--catalogue-zoom`, que `catalogue.css` applique aux pages :
 * la page entière tient alors dans la fenêtre, sans défilement horizontal.
 */
export function CataloguePageScale() {
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".catalogue-shell");
    if (!shell) return;
    const update = () => {
      shell.style.setProperty(
        "--catalogue-zoom",
        a4ZoomFor(document.documentElement.clientWidth).toFixed(4),
      );
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      shell.style.removeProperty("--catalogue-zoom");
    };
  }, []);

  return null;
}
