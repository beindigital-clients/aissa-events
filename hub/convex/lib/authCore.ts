/**
 * Noyau de la connexion, sans base de données : adresse, mot de passe (empreinte PBKDF2-SHA-256), liens secrets, limites d'essais et
 * jeton d'identité signé (JWT RS256) que Convex vérifie grâce à `auth.config.ts`.
 */
const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

/** Un accès (une connexion) dure 30 jours sans activité ; chaque jeton d'identité 30 minutes. */
export const SESSION_MS = 30 * DAY_MS;
export const TOKEN_MS = 30 * MIN_MS;
/** Le lien « mot de passe oublié » vaut 1 heure ; l'invitation 7 jours. */
export const RESET_MS = 60 * MIN_MS;
export const INVITE_MS = 7 * DAY_MS;
/** 8 mots de passe ratés par quart d'heure et par compte, puis le compte refuse même le bon. */
export const MAX_FAILED = 8;
export const FAILED_WINDOW_MS = 15 * MIN_MS;
/** 3 demandes de réinitialisation par heure et par compte. */
export const MAX_RESET_REQUESTS = 3;
export const RESET_WINDOW_MS = 60 * MIN_MS;
/** La date de dernière activité n'est réécrite que si elle a plus de 5 minutes. */
export const TOUCH_MS = 5 * MIN_MS;
export const MAX_SESSIONS_PER_USER = 20;
/** Textes que l'écran reconnaît pour revenir à la connexion. */
export const SIGN_IN_REQUIRED = "Connexion requise";
export const SESSION_EXPIRED = "Session expirée : reconnectez-vous";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 128;
export const PBKDF2_ITERATIONS = 210_000;
export const MAX_NAME = 80;

// ------------------------------------------------------------------------------------------------ e-mail

/** Adresse en minuscules et sans espaces autour ; `null` si elle n'a pas la forme d'une adresse (254 caractères au plus). */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  // `\x22` est le guillemet droit : écrit ainsi, l'expression garde le même sens sans guillemet nu dans le fichier
  if (!/^[^\s@<>()[\]\\,;:\x22]+@[^\s@<>()[\]\\,;:\x22]+\.[^\s@<>()[\]\\,;:\x22]{2,}$/.test(email)) return null;
  if (email.includes("..") || email.startsWith(".") || email.split("@")[0].endsWith(".")) return null;
  return email;
}

/** Nom d'affichage propre : espaces réduits, 80 caractères au plus ; `null` si vide. */
export function cleanName(raw: string): string | null {
  const name = raw.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();
  return name || null;
}

// ------------------------------------------------------------------------------------------------ mot de passe

const COMMON = new Set([
  "password", "password1", "password123", "motdepasse", "motdepasse1", "azertyuiop", "azerty1234", "azerty123456", "qwertyuiop", "qwerty12345",
  "1234567890", "12345678910", "0123456789", "123456789a", "iloveyou12", "azertyazerty", "admin12345", "bienvenue1", "bienvenue123", "aissaevents",
  "changeme123", "letmein1234", "welcome1234", "abcdefghij", "0000000000", "1111111111", "motdepasse123", "passw0rd123",
]);

/** Règles du mot de passe : longueur, pas un mot de passe banal, rien de l'adresse e-mail. */
export function checkPassword(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD) return `Choisissez un mot de passe d'au moins ${MIN_PASSWORD} caractères.`;
  if (password.length > MAX_PASSWORD) return `Ce mot de passe est trop long (${MAX_PASSWORD} caractères au plus).`;
  if (/^(.)\1+$/.test(password)) return "Ce mot de passe est trop simple.";
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "Ce mot de passe est trop courant. Choisissez-en un autre.";
  if (email) {
    const local = email.split("@")[0].toLowerCase();
    if (lower === email.toLowerCase() || (local.length >= 4 && lower.includes(local))) return "Le mot de passe ne doit pas reprendre votre adresse e-mail.";
  }
  return null;
}

const toHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

export interface PasswordRecord {
  hash: string;
  salt: string;
  iterations: number;
}

/**
 * Empreinte d'un mot de passe : jamais le mot de passe lui-même. Sel propre à chaque compte, nombre de tours gardé avec l'empreinte.
 */
export async function hashSecret(password: string, iterations = PBKDF2_ITERATIONS): Promise<PasswordRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: toHex(await derive(password, salt, iterations)), salt: toHex(salt), iterations };
}

/** Le mot de passe correspond-il à l'empreinte ? Comparaison en temps constant. */
export async function verifySecret(password: string, record: PasswordRecord): Promise<boolean> {
  const got = await derive(password, fromHex(record.salt), record.iterations);
  const want = fromHex(record.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/**
 * Même coût qu'une vérification, sans compte : une adresse inconnue ne répond pas plus vite qu'une adresse connue.
 */
export async function burnTime(password: string): Promise<void> {
  await derive(password, new Uint8Array(16), PBKDF2_ITERATIONS);
}

// ------------------------------------------------------------------------------------------------ jetons secrets

export const b64urlEncode = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const b64urlDecode = (text: string): Uint8Array => {
  const pad = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
};

/** Jeton secret de 256 bits (43 caractères). Seule son empreinte est gardée. */
export const newSecretToken = (): string => b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));

export const isSecretToken = (value: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(value);

export async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

// ------------------------------------------------------------------------------------------------ essais limités

/** Les instants encore dans la fenêtre. */
export const recent = (times: readonly number[] | undefined, now: number, windowMs: number): number[] => (times ?? []).filter((t) => now - t < windowMs);

export const tooManyFailures = (times: readonly number[] | undefined, now: number): boolean => recent(times, now, FAILED_WINDOW_MS).length >= MAX_FAILED;

// ------------------------------------------------------------------------------------------------ jeton d'identité (JWT RS256)

export interface SigningKey {
  kid: string;
  /** Clé privée PKCS#8, en base64. */
  privatePkcs8: string;
  /** Clé publique au format JWK (texte JSON). */
  publicJwk: string;
}

/** Nouvelle paire de clés RSA 2048 bits pour signer les jetons d'identité. */
export async function generateSigningKey(): Promise<SigningKey> {
  const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  const kid = b64urlEncode(crypto.getRandomValues(new Uint8Array(9)));
  return { kid, privatePkcs8: b64urlEncode(pkcs8), publicJwk: JSON.stringify({ kty: jwk.kty, n: jwk.n, e: jwk.e }) };
}

/** Une clé publique au format attendu par un point JWKS. */
export function jwkEntry(key: Pick<SigningKey, "kid" | "publicJwk">): Record<string, string> {
  const jwk = JSON.parse(key.publicJwk) as { kty: string; n: string; e: string };
  return { kty: jwk.kty, n: jwk.n, e: jwk.e, kid: key.kid, alg: "RS256", use: "sig" };
}

export interface IdentityClaims {
  issuer: string;
  audience: string;
  userId: string;
  sessionId: string;
  now: number;
}

/** Jeton d'identité signé : qui (`sub`), par quel accès (`sid`), valable `TOKEN_MS`. */
export async function signIdentity(key: SigningKey, claims: IdentityClaims): Promise<{ jwt: string; expiresAt: number }> {
  const iat = Math.floor(claims.now / 1000);
  const exp = iat + Math.floor(TOKEN_MS / 1000);
  const enc = (value: unknown) => b64urlEncode(new TextEncoder().encode(JSON.stringify(value)));
  const head = enc({ alg: "RS256", typ: "JWT", kid: key.kid });
  const body = enc({ iss: claims.issuer, aud: claims.audience, sub: claims.userId, sid: claims.sessionId, iat, exp });
  const priv = await crypto.subtle.importKey("pkcs8", b64urlDecode(key.privatePkcs8) as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", priv, new TextEncoder().encode(`${head}.${body}`)));
  return { jwt: `${head}.${body}.${b64urlEncode(sig)}`, expiresAt: exp * 1000 };
}

/**
 * Vérifie la signature et les dates d'un jeton d'identité (utile aux tests et à un contrôle de secours).
 */
export async function verifyIdentity(jwt: string, publicJwk: string, now: number, expected: { issuer: string; audience: string }): Promise<{ sub: string; sid: string } | null> {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const jwk = JSON.parse(publicJwk) as JsonWebKey;
    const pub = await crypto.subtle.importKey("jwk", { ...jwk, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pub, b64urlDecode(parts[2]) as BufferSource, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1]))) as { iss: string; aud: string; sub: string; sid: string; exp: number; iat: number };
    if (claims.iss !== expected.issuer || claims.aud !== expected.audience) return null;
    if (claims.exp * 1000 <= now || claims.iat * 1000 > now + MIN_MS) return null;
    return { sub: claims.sub, sid: claims.sid };
  } catch {
    return null;
  }
}
