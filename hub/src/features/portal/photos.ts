/** Photos de l'Espace Events déjà publiées sur le site, recompressées. */
import type { DECOR_STYLES } from "@shared/labels";

const BY_TYPE: Record<string, { name: string; position?: string }> = {
  Mariage: { name: "arche", position: "50% 20%" },
  Henné: { name: "ceremonie" },
  Baptême: { name: "verriere", position: "50% 65%" },
  Anniversaire: { name: "ballons", position: "50% 30%" },
  "Baby shower": { name: "ballons", position: "50% 30%" },
  "Fête privée": { name: "ballons", position: "50% 30%" },
  Séminaire: { name: "banquet" },
  Afterwork: { name: "table" },
  "Fête d'entreprise": { name: "table" },
};
export const photoOf = (type: string): { src: string; position: string } => {
  const p = BY_TYPE[type] ?? { name: "verriere", position: "50% 65%" };
  return { src: `/photos/${p.name}.webp`, position: p.position ?? "50% 50%" };
};

export const STYLES: Record<(typeof DECOR_STYLES)[number], { src: string; text: string }> = {
  Chic: { src: "/photos/style-chic.webp", text: "Lignes épurées, touches dorées" },
  Bohème: { src: "/photos/style-boheme.webp", text: "Fleurs séchées, bois, tons doux" },
  Orientale: { src: "/photos/style-orientale.webp", text: "Lanternes dorées, drapés, couleurs profondes" },
  "Afro Chic": { src: "/photos/style-afro-chic.webp", text: "Ocre, doré et terracotta" },
};
