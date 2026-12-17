import { readSubmittedValues, type SubmittedValues } from "./form-data";

type SubmitState = {
  status: string;
  errors?: unknown;
  generalError?: string;
  values?: SubmittedValues;
};

export const SUBMIT_FAILED_MESSAGE =
  "Nous n'avons pas pu envoyer votre demande. Vérifiez votre connexion et réessayez, ou contactez-nous par téléphone.";

/** Erreurs de contrôle de flux de Next (redirect, not-found) : à relancer, pas à avaler. */
function isNextControlFlowError(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") ||
      digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") ||
      digest === "NEXT_NOT_FOUND")
  );
}

/** Propriétés que React lit sur une Server Action pour rendre l'action HTML réelle du formulaire. */
const FORM_ACTION_HOOKS = ["$$FORM_ACTION", "$$IS_SIGNATURE_EQUAL", "bind"] as const;

/**
 * Entoure une Server Action de formulaire pour qu'un échec de l'appel lui-même
 * (coupure réseau, erreur HTTP 500 levée par le serveur) ne détruise pas la page.
 *
 * Pourquoi : quand l'appel échoue, la Server Action lève une exception. Branchée
 * directement sur `useActionState`, elle remonte à la frontière d'erreur du site,
 * qui remplace toute la page par « Oups, une erreur est survenue » et fait perdre
 * ce que le visiteur a saisi. Ici on renvoie à la place un état d'erreur : le
 * formulaire reste affiché avec son message et les valeurs saisies.
 *
 * Les réponses normales de l'action (succès, erreurs de champ, limite de débit)
 * passent sans changement.
 */
export function withSubmitFallback<S extends SubmitState>(
  action: (previous: S, formData: FormData) => Promise<S>,
): (previous: S, formData: FormData) => Promise<S> {
  const wrapped = async (previous: S, formData: FormData): Promise<S> => {
    try {
      return await action(previous, formData);
    } catch (error) {
      if (isNextControlFlowError(error)) throw error;
      console.error("[contact] L'envoi du formulaire a échoué :", error);
      return {
        ...previous,
        status: "error",
        errors: undefined,
        generalError: SUBMIT_FAILED_MESSAGE,
        values: readSubmittedValues(formData),
      };
    }
  };

  // Envoi avant hydratation : React rend l'action HTML réelle (méthode POST et champs
  // $ACTION_REF) à partir de propriétés de la Server Action. Sans elles, il rend
  // `javascript:throw …` et un envoi fait avant le chargement du JavaScript ne part
  // pas. Leur implémentation s'appuie sur `this`, et React lie l'action à son état avec
  // `bind` avant de lire ces propriétés : on les rappelle toutes sur l'action d'origine.
  // Ce `bind` ne sert qu'au rendu serveur du formulaire ; l'appel réel passe par `wrapped`.
  const reference = action as unknown as Record<string, unknown>;
  if (typeof reference.$$FORM_ACTION === "function") {
    for (const hook of FORM_ACTION_HOOKS) {
      const original = reference[hook];
      if (typeof original === "function") {
        (wrapped as unknown as Record<string, unknown>)[hook] = (...args: unknown[]) =>
          (original as (...a: unknown[]) => unknown).apply(action, args);
      }
    }
  }

  return wrapped;
}
