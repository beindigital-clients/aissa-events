"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import { CircleCheckIcon } from "lucide-react";
import type { api } from "@convex/_generated/api";
import { CopyButton } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mailHref, whatsappHref } from "@shared/contact";

export type Dossier = NonNullable<FunctionReturnType<typeof api.dossier.get>>;
export type Tab = "suivi" | "contrat" | "prestations" | "prestataires" | "lieu" | "jour" | "finances";

/** Les fenêtres ouvertes depuis plusieurs endroits du dossier. */
export type Window = { kind: "caution_recevoir" } | { kind: "caution_rendre" } | { kind: "details" } | { kind: "annuler" } | { kind: "message"; text: string } | { kind: "payer"; invoiceId: string } | null;
interface Tools {
  d: Dossier;
  /** Le dossier ne change plus : événement annulé. */
  closed: boolean;
  admin: boolean;
  open: (w: Window) => void;
  goTab: (t: Tab, more?: Record<string, string | null>) => void;
}
const Ctx = createContext<Tools | null>(null);
export const DossierProvider = Ctx.Provider;
export function useDossier(): Tools {
  const t = useContext(Ctx);
  if (!t) throw new Error("useDossier hors du dossier");
  return t;
}

/** Une ligne de liste vide, dans un bloc qui a déjà son titre. */
export const Nothing = ({ children }: { children: ReactNode }) => <p className="border-t px-5 py-6 text-muted-foreground">{children}</p>;
export const AllGood = ({ children }: { children: ReactNode }) => <p className="flex items-center gap-2.5 border-t px-5 py-5 text-muted-foreground"><CircleCheckIcon aria-hidden className="size-5 shrink-0 text-tone-green" />{children}</p>;

/** Le message n'est pas parti tout seul : à copier, ou à ouvrir dans sa propre messagerie. */
export function MessageDialog({ text, subject, to, onClose }: { text: string; subject: string; to: { name: string; email?: string; phone?: string } | null; onClose: () => void }) {
  const wa = to?.phone ? whatsappHref(to.phone, text) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Message à envoyer vous-même</DialogTitle>
          <DialogDescription>{to?.email ? "L'envoi automatique n'est pas branché. Copiez ce message, ou ouvrez-le dans votre messagerie." : `${to?.name ?? "Le client"} n'a pas d'adresse e-mail dans sa fiche. Envoyez ce message autrement.`}</DialogDescription>
        </DialogHeader>
        <p className="max-h-72 overflow-y-auto rounded-lg bg-muted px-4 py-3 break-words whitespace-pre-wrap" tabIndex={0} role="group" aria-label="Message">{text}</p>
        <DialogFooter>
          {wa ? <Button variant="outline" asChild><a href={wa} target="_blank" rel="noopener noreferrer">Ouvrir WhatsApp</a></Button> : null}
          {to?.email ? <Button variant="outline" asChild><a href={mailHref(to.email, subject, text)}>Ouvrir ma messagerie</a></Button> : null}
          <CopyButton text={text} label="Copier le message" done="Message copié." variant="default" />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
