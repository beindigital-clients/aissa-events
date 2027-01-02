"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Zone qui défile à l'horizontale (tableau large sur téléphone). Sans focus, le clavier ne peut pas la faire défiler (règle axe
 * `scrollable-region-focusable`) : elle prend donc le focus (Tab, puis les flèches), avec un nom et un rôle pour les lecteurs d'écran.
 *
 * Un bord qui s'estompe (classe `scroll-fade`, voir globals.css) montre de quel côté il reste du contenu : sans cet indice, une colonne
 * hors de l'écran (statut, montant) passe pour absente. Les attributs `data-fade-start` et `data-fade-end` suivent le défilement.
 */
function ScrollRegion({
  label,
  className,
  ref,
  ...props
}: React.ComponentProps<"div"> & { label: string }) {
  const own = React.useRef<HTMLDivElement | null>(null)
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      own.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )

  React.useEffect(() => {
    const el = own.current
    if (!el) return
    const update = () => {
      el.toggleAttribute("data-fade-start", el.scrollLeft > 1)
      el.toggleAttribute("data-fade-end", el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update)
    observer?.observe(el)
    for (const child of Array.from(el.children)) observer?.observe(child)
    return () => {
      el.removeEventListener("scroll", update)
      observer?.disconnect()
    }
  }, [])

  return (
    <div
      ref={setRef}
      role="group"
      tabIndex={0}
      aria-label={label}
      className={cn("scroll-fade overflow-x-auto rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", className)}
      {...props}
    />
  )
}

export { ScrollRegion }
