/** En dessous, une meta description est trop courte pour être utile dans les résultats. */
export const MIN_DESCRIPTION_LENGTH = 70;

/**
 * Meta description d'une réalisation. Le sous-titre italique du CMS tient parfois en
 * quelques mots (« tournesols et bleu nuit ») : on le complète avec le titre et le lieu
 * déjà saisis dans Sanity, sans rien ajouter d'autre.
 */
export function buildRealisationDescription({
  title,
  subtitle,
  location,
}: {
  title?: string | null;
  subtitle?: string | null;
  location?: string | null;
}): string | undefined {
  const sub = subtitle?.trim();
  if (sub && sub.length >= MIN_DESCRIPTION_LENGTH) return sub;

  const name = title?.trim();
  const place = location?.trim();
  const lead = [name, sub].filter(Boolean).join(" : ").replace(/[.!?…\s]+$/u, "");
  if (!lead) return undefined;

  const where = place ? ` à ${place}` : "";
  return `${lead}. Découvrez cette réalisation d'Aïssa Events${where}.`;
}
