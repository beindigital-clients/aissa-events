"use client"

import * as React from "react"

/**
 * Le retour du focus à la fermeture d'une fenêtre (`Dialog`, `AlertDialog`, `Sheet`) ouverte par un état (`open`, sans bouton déclencheur
 * Radix) : Radix ne sait alors pas à qui le rendre et le laisse à la page. On note l'élément qui avait le focus au moment où `open`
 * passe à vrai, avant que le contenu ne s'affiche (un champ en `autoFocus` le prendrait sinon), et le contenu le lui rend en se fermant.
 */
export const ReturnFocusContext = React.createContext<HTMLElement | null>(null)

const activeElement = (): HTMLElement | null => {
  if (typeof document === "undefined") return null
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

/** L'élément à qui rendre le focus, noté quand `open` passe à vrai (ou au montage, si la fenêtre s'ouvre en se montant). */
export function useReturnFocusTarget(open: boolean | undefined): HTMLElement | null {
  const [wasOpen, setWasOpen] = React.useState(open)
  const [target, setTarget] = React.useState<HTMLElement | null>(() => (open ? activeElement() : null))
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setTarget(activeElement())
  }
  return target
}

/** À la fermeture : rend le focus à `target`, sauf si la fenêtre en a décidé autrement (`preventDefault` dans son `onCloseAutoFocus`). */
export function restoreFocus(event: Event, target: HTMLElement | null) {
  if (!event.defaultPrevented && target?.isConnected) {
    event.preventDefault()
    target.focus()
  }
}
