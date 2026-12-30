/**
 * Choix proposés par le formulaire « Espace Events ». Les libellés reprennent
 * mot pour mot ceux du Google Form de l'agence : une valeur différente serait
 * refusée par le formulaire Google lors de l'enregistrement dans son Sheet.
 */
export const RECEPTION_OPTIONS = [
  "Assis à table pour un repas ou une réception",
  "Principalement debout, avec un buffet ou un cocktail",
] as const;

export const SERVICE_OPTIONS = [
  "Décoration",
  "Vaisselle",
  "Ménage de fin d’événement",
  "Sonorisation",
  "Traiteur",
  "DJ / Animation",
  "Coordination / Organisation",
] as const;
