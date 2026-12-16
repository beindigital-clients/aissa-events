import "server-only";
import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

/**
 * Factory de rate-limit Upstash, réutilisable par plusieurs surfaces
 * (formulaire de contact, routes admin blog, webhook Meta, etc.).
 *
 * Deux situations dégradées, volontairement traitées différemment :
 *
 * - `KV_REST_API_URL` / `KV_REST_API_TOKEN` manquants (jamais configuré) :
 *   un plafond EN MÉMOIRE, avec les mêmes limites, prend le relais. Il est propre
 *   à chaque instance serveur donc partiel, mais il arrête un script naïf sans
 *   nouvelle infrastructure. En production, une alerte forte est journalisée une
 *   fois par préfixe : la vraie solution est de configurer Upstash.
 * - Upstash configuré mais qui échoue en cours de route (jeton périmé, coupure) :
 *   la demande passe (ouverture) et l'erreur est journalisée. Perdre le contact
 *   d'un client est pire que quelques envois en trop pendant une panne ; sans ce
 *   rattrapage, l'exception d'une Server Action remplace la page par un écran
 *   d'erreur et la demande est perdue.
 */

type Limiter = ReturnType<typeof Ratelimit.slidingWindow>;

type Options = {
  prefix: string;
  limiter: Limiter;
  /**
   * Même limite que `limiter`, exprimée en nombre et en millisecondes pour le
   * plafond en mémoire (le limiteur Upstash est opaque). À garder identique.
   */
  fallback: { max: number; windowMs: number };
  /**
   * Si Upstash échoue en cours de route : `false` (défaut) laisse passer la demande,
   * `true` relance l'erreur pour que l'appelant refuse (routes admin payantes).
   */
  failClosed?: boolean;
};

/** Longueur maximale d'un identifiant : borne la mémoire et la taille de la clé Redis. */
const MAX_IDENTIFIER_LENGTH = 128;

const cache = new Map<string, Ratelimit | null>();

function getRatelimit({ prefix, limiter }: Options): Ratelimit | null {
  if (cache.has(prefix)) return cache.get(prefix) ?? null;

  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        `[rate-limit:${prefix}] KV_REST_API_URL / KV_REST_API_TOKEN manquants : plafond EN MÉMOIRE uniquement (par instance serveur, partiel). Configurez Upstash.`,
      );
    }
    cache.set(prefix, null);
    return null;
  }

  const redis = new Redis({ url, token });
  const rl = new Ratelimit({
    redis,
    limiter,
    analytics: true,
    prefix,
  });
  cache.set(prefix, rl);
  return rl;
}

export type RateLimitResult = {
  success: boolean;
  remaining: number;
  reset: number;
  configured: boolean;
};

type Window = { count: number; resetAt: number };

/** Compteurs du plafond en mémoire : préfixe, puis identifiant. */
const memory = new Map<string, Map<string, Window>>();
const MAX_TRACKED_IDENTIFIERS = 10_000;

/** Fenêtre fixe en mémoire : la 1re demande ouvre la fenêtre, les suivantes la remplissent. */
function checkMemory(
  prefix: string,
  identifier: string,
  { max, windowMs }: Options["fallback"],
): RateLimitResult {
  const now = Date.now();
  let bucket = memory.get(prefix);
  if (!bucket) {
    bucket = new Map();
    memory.set(prefix, bucket);
  }

  // Borne la mémoire quand un NOUVEL identifiant arrive : on retire d'abord les
  // fenêtres expirées, puis, si une attaque multiplie les identifiants, le plus
  // ancien. Un identifiant déjà suivi ne déclenche rien, pour ne jamais effacer
  // son propre compteur en le consultant.
  if (bucket.size >= MAX_TRACKED_IDENTIFIERS && !bucket.has(identifier)) {
    for (const [id, w] of bucket) if (w.resetAt <= now) bucket.delete(id);
    if (bucket.size >= MAX_TRACKED_IDENTIFIERS) {
      const oldest = bucket.keys().next().value;
      if (oldest !== undefined) bucket.delete(oldest);
    }
  }

  let current = bucket.get(identifier);
  if (!current || current.resetAt <= now) {
    current = { count: 0, resetAt: now + windowMs };
    bucket.set(identifier, current);
  }
  current.count += 1;

  return {
    success: current.count <= max,
    remaining: Math.max(0, max - current.count),
    reset: current.resetAt,
    configured: false,
  };
}

export async function checkRateLimit(
  options: Options & { identifier: string },
): Promise<RateLimitResult> {
  const identifier = options.identifier.slice(0, MAX_IDENTIFIER_LENGTH);
  const rl = getRatelimit(options);
  if (!rl) {
    return checkMemory(options.prefix, identifier, options.fallback);
  }
  try {
    const { success, remaining, reset } = await rl.limit(identifier);
    return { success, remaining, reset, configured: true };
  } catch (error) {
    // Le client Upstash recopie la commande (donc la clé : adresse IP ou numéro de
    // téléphone) à la suite du message : on ne garde que la partie avant.
    const message = (error instanceof Error ? error.message : String(error)).split(", command was")[0];
    console.error(
      `[rate-limit:${options.prefix}] Upstash a échoué, ${options.failClosed ? "demande refusée" : "limite ouverte"} :`,
      message,
    );
    if (options.failClosed) throw error;
    return { success: true, remaining: -1, reset: 0, configured: true };
  }
}

export { Ratelimit };
