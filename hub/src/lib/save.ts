"use client";

import { useCallback, useRef, useState } from "react";
// eslint-disable-next-line no-restricted-imports
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Saved } from "@convex/lib/functions";

/** La phrase à montrer. Une erreur imprévue ne dit rien de technique. */
export const errorText = (e: unknown): string => (e instanceof ConvexError && typeof e.data === "string" ? e.data : "Cela n'a pas fonctionné. Vérifiez votre connexion internet, puis réessayez.");

type AnySave = FunctionReference<"mutation", "public", Record<string, unknown>, Saved<unknown>>;
type ValueOf<F extends AnySave> = FunctionReturnType<F> extends Saved<infer R> ? R : never;

/**
 * Enregistre, puis confirme en bas de l'écran avec « Annuler ». En cas d'échec, affiche la raison et rend `undefined`.
 *
 *     const archive = useSave(api.clients.archive);
 *     await archive.run({ id }, "Client archivé.");
 *
 * `message` absent : pas de confirmation (case cochée, champ enregistré tout seul). `pending` sert à désactiver le bouton.
 */
export function useSave<F extends AnySave>(ref: F) {
  const mutate = useMutation(ref) as unknown as (args: FunctionArgs<F>) => Promise<Saved<ValueOf<F>>>;
  const undo = useMutation(api.undo.run);
  const [pending, setPending] = useState(false);
  const busy = useRef(0);
  const run = useCallback(
    async (args: FunctionArgs<F>, message?: string): Promise<ValueOf<F> | undefined> => {
      busy.current += 1;
      setPending(true);
      try {
        const { value, undoId } = await mutate(args);
        if (message)
          toast.success(message.replace(/\.\.$/, "."), { // « Nadia B. » finit déjà par un point
            duration: 9000,
            ...(undoId
              ? {
                  action: {
                    label: "Annuler",
                    onClick: () =>
                      void undo({ undoId }).then(
                        () => toast("C'est annulé."),
                        (e: unknown) => toast.error(errorText(e)),
                      ),
                  },
                }
              : {}),
          });
        return value as ValueOf<F>;
      } catch (e) {
        toast.error(errorText(e), { duration: 9000 });
        return undefined;
      } finally {
        busy.current -= 1;
        if (busy.current === 0) setPending(false);
      }
    },
    [mutate, undo],
  );
  return { run, pending };
}
