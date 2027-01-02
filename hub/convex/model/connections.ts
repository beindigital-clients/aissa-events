import { siteLink } from "./siteSanity";

/** Ce qui relie le hub au site public. Dit seulement si c'est branché, et le nom de ce qui manque : une clé ne sort jamais d'ici. */
export const siteReady = (): { inbox: boolean; editor: boolean; missing: string[] } => {
  const inbox = (process.env.HUB_INTAKE_SECRET ?? "").length >= 32;
  const link = siteLink();
  return { inbox, editor: "link" in link, missing: [...(inbox ? [] : ["HUB_INTAKE_SECRET"]), ...("missing" in link ? link.missing : [])] };
};
