"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useSave } from "@/lib/save";
import { longDay } from "@shared/dates";
import { INVOICE_KIND } from "@shared/labels";
import { formatCents } from "@shared/money";
import { useDossier, type Dossier } from "./shared";

/** Ce qui reste à recevoir sur une facture, avoirs déduits. */
export const owed = (d: Dossier, id: string): number => {
  const i = d.invoices.find((x) => x._id === id);
  return i ? i.amountCents + d.invoices.filter((x) => x.kind === "avoir" && x.status === "emise" && x.refInvoiceId === id).reduce((a, x) => a + x.amountCents, 0) : 0;
};

/** Relance d'une facture : par e-mail si possible, sinon le message est prêt à copier. */
export function useInvoiceActions() {
  const { d, open } = useDossier();
  const save = useSave(api.invoices.remind);
  const remind = async (id: string) => {
    const i = d.invoices.find((x) => x._id === id);
    if (!i) return;
    if (!d.client?.email) return open({ kind: "message", text: `Bonjour ${d.client?.contactName ?? d.client?.name ?? ""},\n\nSauf erreur de ma part, je n'ai pas encore reçu votre ${INVOICE_KIND[i.kind].toLowerCase()} de ${formatCents(owed(d, id))}, attendu le ${longDay(i.dueOn)}.${d.quote ? `\n\nVotre facture : ${d.quote.portal}` : ""}\n\nMerci d'avance,\nAïssa` });
    await save.run({ id: id as Id<"invoices"> }, d.mailReady ? `Relance envoyée à ${d.client.name}.` : "Relance préparée. Copiez-la dans l'onglet Suivi pour l'envoyer.");
  };
  return { remind, pending: save.pending };
}
