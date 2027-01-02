"use client";

import { useState, type ComponentProps } from "react";
import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/kit";
import type { DocumentData, DocumentKind } from "./types";

/** Le moteur PDF pèse lourd : il ne se charge qu'au premier clic. */
export async function downloadPdf<K extends DocumentKind>(kind: K, data: DocumentData[K]): Promise<void> {
  const { renderPdf } = await import("./render");
  const { blob, name } = await renderPdf(kind, data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

type Props<K extends DocumentKind> = Omit<ComponentProps<typeof ActionButton>, "onClick" | "pending"> & { kind: K; data: DocumentData[K] };
/** Télécharge un document en PDF. Ne demande rien au serveur : `data` contient tout. */
export function PdfButton<K extends DocumentKind>({ kind, data, children = "Télécharger le PDF", ...props }: Props<K>) {
  const [pending, setPending] = useState(false);
  return (
    <ActionButton
      variant="outline"
      icon={DownloadIcon}
      {...props}
      pending={pending}
      onClick={() => {
        setPending(true);
        downloadPdf(kind, data)
          .catch(() => toast.error("Le PDF n'a pas pu être préparé. Vérifiez votre connexion, puis réessayez."))
          .finally(() => setPending(false));
      }}
    >
      {children}
    </ActionButton>
  );
}
