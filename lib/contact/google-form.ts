import { z } from "zod";
import type { ContactFormData } from "./schema";

/**
 * Enregistre une demande dans le Google Sheet de l'agence en postant sur le Google
 * Form dont il reçoit les réponses (même effet qu'une réponse envoyée depuis le
 * formulaire public : une ligne de plus dans l'onglet « Réponses »). Aucun
 * identifiant de compte Google n'est nécessaire.
 *
 * Variables d'env (serveur uniquement) :
 *  - GOOGLE_FORM_URL : adresse `…/forms/d/e/<ID>/formResponse` du formulaire
 *  - GOOGLE_FORM_ENTRIES : JSON `{ "name": "entry.123", … }` (voir `ENTRY_KEYS`)
 *
 * Les deux absentes → enregistrement désactivé, le reste du circuit continue.
 */

export type SheetStatus = "saved" | "failed" | "disabled";

const ENTRY_KEYS = [
  "name",
  "phone",
  "email",
  "date",
  "eventType",
  "guestCount",
  "reception",
  "services",
  "note",
] as const;

const GoogleFormConfigSchema = z.object({
  url: z
    .string()
    .url()
    .refine(
      (value) => /^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/formResponse$/.test(value),
      "L'URL doit être celle d'un Google Form (…/forms/d/e/<ID>/formResponse)",
    ),
  entries: z.object(
    Object.fromEntries(
      ENTRY_KEYS.map((key) => [key, z.string().regex(/^entry\.\d+$/, "Attendu : entry.<nombre>")]),
    ) as Record<(typeof ENTRY_KEYS)[number], z.ZodString>,
  ),
});

export type GoogleFormConfig = z.infer<typeof GoogleFormConfigSchema>;
export type GoogleFormEntries = GoogleFormConfig["entries"];

/** Lit la configuration depuis l'environnement. `null` si non configuré, erreur si mal configuré. */
export function parseGoogleFormConfig(
  source: Record<string, string | undefined>,
): GoogleFormConfig | null {
  const url = source.GOOGLE_FORM_URL;
  const rawEntries = source.GOOGLE_FORM_ENTRIES;
  if (!url && !rawEntries) return null;

  let entries: unknown;
  try {
    entries = JSON.parse(rawEntries ?? "");
  } catch {
    throw new Error("GOOGLE_FORM_ENTRIES n'est pas un JSON valide");
  }
  return GoogleFormConfigSchema.parse({ url, entries });
}

/** Corps `application/x-www-form-urlencoded` attendu par le point d'entrée `formResponse`. */
export function buildGoogleFormBody(
  data: ContactFormData,
  entries: GoogleFormEntries,
): URLSearchParams {
  const body = new URLSearchParams();
  body.set(entries.name, `${data.firstName} ${data.lastName}`);
  body.set(entries.phone, data.phone ?? "");
  body.set(entries.email, data.email);

  // Une question « date » de Google Forms attend l'année, le mois et le jour séparés.
  const [year, month, day] = data.eventDate.split("-").map(Number);
  body.set(`${entries.date}_year`, String(year));
  body.set(`${entries.date}_month`, String(month));
  body.set(`${entries.date}_day`, String(day));

  body.set(entries.eventType, data.eventType);
  body.set(entries.guestCount, data.guestCount);
  if (data.reception) body.set(entries.reception, data.reception);
  for (const service of data.services) body.append(entries.services, service);
  body.set(entries.note, data.message ?? "");
  return body;
}

const TIMEOUT_MS = 5000;

/**
 * Poste la demande sur le Google Form. Ne lève jamais d'erreur : une panne de
 * Google ne doit pas faire perdre la demande (l'e-mail part quand même).
 */
export async function pushLeadToGoogleForm(
  data: ContactFormData,
  config: GoogleFormConfig | null,
  fetchImpl: typeof fetch = fetch,
): Promise<SheetStatus> {
  if (!config) return "disabled";
  try {
    const response = await fetchImpl(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: buildGoogleFormBody(data, config.entries),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Google répond 200 quand la réponse est enregistrée, 400 quand une question
    // obligatoire ou un choix manque. Une redirection (ex. page de connexion d'un
    // formulaire réservé) ne prouve rien : elle compte comme un échec.
    const saved = response.ok;
    if (!saved) console.error("[contact] Google Form a refusé la demande, statut", response.status);
    return saved ? "saved" : "failed";
  } catch (error) {
    console.error("[contact] Envoi au Google Form impossible :", error);
    return "failed";
  }
}
