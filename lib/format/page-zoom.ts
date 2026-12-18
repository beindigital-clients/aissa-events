/** Largeur d'une page A4 en pixels CSS : 210 mm × 96 / 25,4. */
export const A4_WIDTH_PX = (210 / 25.4) * 96;

/**
 * Facteur de réduction pour qu'une page A4 de largeur fixe tienne dans une fenêtre
 * de `viewportWidth` pixels : jamais au-dessus de 1 (pas d'agrandissement), jamais
 * négatif ni NaN (largeur invalide → 1, la page garde sa taille).
 */
export function a4ZoomFor(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 1;
  return Math.min(1, viewportWidth / A4_WIDTH_PX);
}
