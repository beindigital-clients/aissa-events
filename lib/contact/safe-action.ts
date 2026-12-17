import { readSubmittedValues, type SubmittedValues } from "./form-data";

type SubmitState = {
  status: string;
  errors?: unknown;
  generalError?: string;
  values?: SubmittedValues;
};

export const SUBMIT_FAILED_MESSAGE =
  "Nous n'avons pas pu envoyer votre message. Vérifiez votre connexion et réessayez, ou contactez-nous par téléphone.";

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
  return async (previous, formData) => {
    try {
      return await action(previous, formData);
    } catch (error) {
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
}
