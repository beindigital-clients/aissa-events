import "server-only";

import { env } from "@/env";
import { checkBlogAdminRateLimit } from "./rate-limit";

const SANITY_API_VERSION = "v2025-02-19";
const ALLOWED_ROLES = new Set(["administrator", "editor", "developer"]);

function json(status: number, error: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/**
 * Vérifie qu'une requête vers les routes IA du Studio est autorisée.
 *
 * Le Studio envoie le jeton de session Sanity de la personne connectée
 * (`Authorization: Bearer <jeton>`). Le serveur le valide auprès de l'API du
 * projet (`/users/me`) et exige un rôle administrateur, éditeur ou développeur.
 * Aucun secret partagé n'est livré au navigateur.
 *
 * Returns null if authorized, or a Response with 401/403/429/503 if not.
 */
export async function checkBlogAdminGate(
  req: Request,
): Promise<Response | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization")?.trim() ?? "");
  const token = match?.[1];
  if (!token) {
    return json(401, "Authorization header manquant");
  }

  let userId: string;
  try {
    const res = await fetch(
      `https://${env.NEXT_PUBLIC_SANITY_PROJECT_ID}.api.sanity.io/${SANITY_API_VERSION}/users/me`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.status === 401 || res.status === 403) {
      return json(403, "Session Sanity invalide");
    }
    if (!res.ok) return json(503, "Vérification Sanity indisponible");

    const user = (await res.json()) as {
      id?: string;
      roles?: Array<{ name?: string }>;
    };
    const allowed = user.roles?.some((r) => r.name && ALLOWED_ROLES.has(r.name));
    if (!user.id || !allowed) return json(403, "Droits insuffisants");
    userId = user.id;
  } catch {
    return json(503, "Vérification Sanity indisponible");
  }

  let rl: Awaited<ReturnType<typeof checkBlogAdminRateLimit>>;
  try {
    rl = await checkBlogAdminRateLimit(userId);
  } catch {
    return json(503, "Limitation de débit indisponible");
  }
  if (!rl.success) {
    return json(429, "Trop de requêtes. Réessaye dans une minute.", {
      "Retry-After": Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000)).toString(),
    });
  }

  return null;
}
