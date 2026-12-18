/**
 * Chargement et retrait du widget Limova (chatbot externe).
 *
 * Le script de Limova injecte une iframe fixe dans `<body>`. Quand le visiteur
 * retire son accord, on enlève le script et cette iframe : la page n'est pas
 * rechargée, donc un formulaire en cours de saisie n'est pas perdu.
 */
export const LIMOVA_ORIGIN = "https://limova-web-sltj.onrender.com";
export const LIMOVA_SRC = `${LIMOVA_ORIGIN}/scripts/chatbot-loader.js`;
export const LIMOVA_CONNECTION_ID = "9b0b1115-18a7-48b4-a3fb-986a57ca1889";
export const LIMOVA_SCRIPT_ID = "limova-chatbot-loader";

/** Le script ajouté et pas encore retiré ; `null` quand l'accord est retiré. */
let current: HTMLScriptElement | null = null;

function removeFrames(): void {
  for (const frame of document.querySelectorAll("iframe")) {
    if (frame.src.startsWith(`${LIMOVA_ORIGIN}/`)) frame.remove();
  }
}

/** Ajoute le script de Limova s'il n'est pas déjà dans la page. */
export function loadAssistant(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(LIMOVA_SCRIPT_ID)) return;
  const script = document.createElement("script");
  script.id = LIMOVA_SCRIPT_ID;
  script.src = LIMOVA_SRC;
  script.async = true;
  script.dataset.connectionId = LIMOVA_CONNECTION_ID;
  // Un script retiré pendant son téléchargement s'exécute quand même et injecte son
  // iframe. Si l'accord a été retiré entre-temps, on balaie l'iframe à la fin.
  script.addEventListener("load", () => {
    if (current === null) removeFrames();
  });
  current = script;
  document.body.appendChild(script);
}

/** Retire le script de Limova et l'iframe qu'il a injectée. */
export function removeAssistant(): void {
  if (typeof document === "undefined") return;
  current = null;
  document.getElementById(LIMOVA_SCRIPT_ID)?.remove();
  removeFrames();
}
