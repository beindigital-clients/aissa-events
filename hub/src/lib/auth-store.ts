/** Le jeton d'accès, gardé par ce navigateur. Il ne sert qu'à obtenir un jeton d'identité de 30 minutes (`auth-client.tsx`). */
const KEY = "aissa-hub.session";
const listeners = new Set<() => void>();
let memory: string | null = null;

const read = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return memory;
  }
};
export const getSession = (): string | null => read();
export function setSession(token: string | null): void {
  memory = token;
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* stockage refusé : l'accès dure le temps de la page */
  }
  listeners.forEach((l) => l());
}
export function subscribeSession(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => (e.key === KEY || e.key === null) && onChange();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}
/** « Mac, Chrome » : aide à reconnaître un appareil. */
export const deviceName = (): string => navigator.userAgent.slice(0, 160);
