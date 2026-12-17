import "server-only";
import { checkRateLimit, Ratelimit, type RateLimitResult } from "@/lib/rate-limit";

/**
 * Rate-limit des routes /api/admin/blog/* : 20 requêtes / minute / utilisateur Studio.
 *
 * L'authentification par session Sanity est couplée à un rate-limit par
 * utilisateur pour borner les coûts en cas d'abus ou d'erreur accidentelle.
 */
export async function checkBlogAdminRateLimit(
  identifier: string,
): Promise<RateLimitResult> {
  return checkRateLimit({
    identifier,
    prefix: "aissa:blog-admin",
    limiter: Ratelimit.slidingWindow(20, "1 m"),
    fallback: { max: 20, windowMs: 60 * 1000 },
    // Routes IA payantes : en cas de panne d'Upstash, `lib/blog/auth.ts` répond 503.
    failClosed: true,
  });
}
