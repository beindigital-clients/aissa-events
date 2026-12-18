/**
 * Quelles erreurs de validation un formulaire de contact affiche encore.
 *
 * Le serveur renvoie les erreurs de tout l'envoi. Tant que le visiteur ne renvoie
 * rien, elles resteraient affichées même après correction (R3-INT-003). Règle :
 *  - l'erreur d'un champ disparaît dès que le visiteur le modifie (`cleared`) ;
 *  - le message général « Merci de corriger les champs signalés. » disparaît quand
 *    plus aucune erreur de champ n'est visible ;
 *  - une erreur sans champ (échec serveur, limite d'envoi) reste affichée.
 * Le prochain envoi renvoie un nouvel état : `cleared` repart de zéro.
 */
type ErrorState = {
  status: string;
  errors?: Partial<Record<string, string[] | undefined>>;
  generalError?: string;
};

export type VisibleErrors = {
  /** Premier message d'erreur encore affiché pour ce champ. */
  field: (name: string) => string | undefined;
  /** Au moins un champ garde une erreur affichée. */
  hasFieldErrors: boolean;
  /** Message général à afficher, ou `undefined`. */
  generalError: string | undefined;
};

export function visibleErrors(
  state: ErrorState,
  cleared: ReadonlySet<string>,
): VisibleErrors {
  const errors = state.status === "error" ? state.errors : undefined;
  const field = (name: string) =>
    cleared.has(name) ? undefined : errors?.[name]?.[0];

  const names = Object.keys(errors ?? {});
  const hadFieldErrors = names.some((name) => Boolean(errors?.[name]?.[0]));
  const hasFieldErrors = names.some((name) => Boolean(field(name)));

  // Les erreurs de champ viennent d'être toutes corrigées : le message qui les
  // résumait n'a plus d'objet.
  const generalError =
    hadFieldErrors && !hasFieldErrors ? undefined : state.generalError;

  return { field, hasFieldErrors, generalError };
}
