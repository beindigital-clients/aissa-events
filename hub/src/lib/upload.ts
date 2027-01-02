"use client";

import { useCallback } from "react";
import type { Id } from "@convex/_generated/dataModel";

const MAX = 10 * 1024 * 1024;

/** Réduit une photo de téléphone avant l'envoi : 2 000 px au plus, en JPEG. Un PDF ou une petite image part telle quelle. */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

/** Dépose un fichier dans le stockage de Convex et rend son identifiant. `getUrl` demande une adresse d'envoi à usage unique. */
export function useUpload(getUrl: () => Promise<string>) {
  return useCallback(
    async (file: File): Promise<Id<"_storage">> => {
      const body = await shrink(file);
      if (body.size > MAX) throw new Error("Ce fichier dépasse 10 Mo. Choisissez-en un plus léger.");
      const res = await fetch(await getUrl(), { method: "POST", headers: { "Content-Type": body.type || "application/octet-stream" }, body });
      if (!res.ok) throw new Error("Le fichier n'est pas arrivé. Réessayez.");
      return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
    },
    [getUrl],
  );
}
