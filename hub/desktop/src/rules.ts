/** Ce qui s'ouvre dans la fenêtre, ce qui part dans le navigateur, ce qui est refusé, et la place de la fenêtre. Module pur, testé. */

/** L'adresse du hub, fixée à la fabrication. HTTPS obligatoire, sauf sur cet ordinateur pour un essai. */
export function hubOrigin(raw: string): string {
  const url = new URL(raw);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("L'adresse du hub doit commencer par https://");
  return url.origin;
}
const parse = (raw: string): URL | null => {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
};
/** L'espace client est fait pour le navigateur de la cliente : l'application l'ouvre aussi là-bas, comme elle le verra. */
export const isApp = (raw: string, origin: string): boolean => {
  const url = parse(raw);
  return !!url && url.origin === origin && !/^\/espace(\/|$)/.test(url.pathname);
};
/** Le web, un e-mail, un appel. Jamais `file:` ni un protocole inconnu. */
export const isExternal = (raw: string): boolean => ["https:", "http:", "mailto:", "tel:"].includes(parse(raw)?.protocol ?? "");

export type Opening = "fenetre" | "apercu" | "navigateur" | "refus";
export function opening(raw: string, origin: string): Opening {
  if (raw === "" || raw === "about:blank" || raw.startsWith(`blob:${origin}/`)) return "apercu";
  if (isApp(raw, origin)) return "fenetre";
  return isExternal(raw) ? "navigateur" : "refus";
}

export interface Bounds { x: number; y: number; width: number; height: number }
export const MIN_WIDTH = 900;
export const MIN_HEIGHT = 620;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Relit la place gardée sur le disque. Un fichier abîmé vaut « jamais ouverte ». */
export function readBounds(text: string): { bounds: Bounds | null; maximized: boolean } {
  try {
    const r = JSON.parse(text) as { bounds?: Partial<Bounds> | null; maximized?: unknown } | null;
    const b = r?.bounds;
    return { bounds: b && num(b.x) && num(b.y) && num(b.width) && num(b.height) ? { x: b.x, y: b.y, width: b.width, height: b.height } : null, maximized: r?.maximized === true };
  } catch {
    return { bounds: null, maximized: false };
  }
}
/** La dernière place si un écran branché la montre encore, sinon une fenêtre centrée. */
export function startBounds(saved: Bounds | null, screens: readonly Bounds[]): Partial<Bounds> & { width: number; height: number } {
  if (!saved) return { width: 1440, height: 900 };
  const width = Math.max(MIN_WIDTH, saved.width);
  const height = Math.max(MIN_HEIGHT, saved.height);
  const seen = screens.some((s) => saved.x + width > s.x + 100 && saved.x < s.x + s.width - 100 && saved.y >= s.y - 1 && saved.y < s.y + s.height - 44);
  return seen ? { x: saved.x, y: saved.y, width, height } : { width, height };
}
