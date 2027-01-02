"use client";

import { useFile as useCatalogFile } from "@/features/catalog/pieces";

/** Même dépôt de fichier que le reste du Hub, sous le nom qu'utilisent les finances. */
export function useFile() {
  const { upload, pending } = useCatalogFile();
  return { send: upload, pending };
}
