"use server";

import { createHash, timingSafeEqual } from "node:crypto";

import { sanityWriteClient } from "@/lib/sanity/client.server";
import { clearAgentSettingsCache } from "@/lib/whatsapp/agent-settings";

/**
 * Compare le secret reçu à `ADMIN_AGENT_HEALTH_SECRET` en temps constant.
 * Les deux valeurs passent par SHA-256 pour comparer deux tampons de même
 * longueur (`timingSafeEqual` lève une erreur sinon, ce qui révélerait la
 * longueur du secret).
 */
function secretMatches(provided: unknown, expected: string | undefined): boolean {
  if (!expected || typeof provided !== "string" || provided === "") return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Met en pause ou relance l'assistante WhatsApp / Instagram.
 *
 * Une Server Action est un point d'entrée HTTP à part entière : l'identifiant
 * de l'action peut fuiter (historique, proxy, capture) et un appel direct ne
 * passe pas par la page. L'action vérifie donc elle-même le secret, que le
 * formulaire de la page renvoie dans le champ caché `secret`.
 */
export async function togglePauseAction(formData: FormData) {
  if (!secretMatches(formData.get("secret"), process.env.ADMIN_AGENT_HEALTH_SECRET)) {
    throw new Error("Accès refusé");
  }

  const action = formData.get("action");
  const pause = action === "pause";
  const rawReason = formData.get("reason");
  const reason = typeof rawReason === "string" ? rawReason : "";

  await sanityWriteClient
    .patch("agentSettings")
    .set({
      pauseAgent: pause,
      pauseReason: pause ? reason || "Activé depuis /admin/agent-health" : "",
      lastModifiedAt: new Date().toISOString(),
      lastModifiedBy: "admin-panel",
    })
    .commit();

  clearAgentSettingsCache();
}
