"use server";

import { headers } from "next/headers";
import {
  ContactFormSchema,
  type ContactFormData,
  type ContactFormErrors,
} from "@/lib/contact/schema";
import { checkContactRateLimit } from "@/lib/contact/rate-limit";
import {
  isHoneypotTriggered,
  nullToUndefined,
  readSubmittedValues,
} from "@/lib/contact/form-data";
import { sendLeadEmail } from "@/lib/contact/resend";
import { pushLeadToHubspot } from "@/lib/contact/hubspot";
import {
  parseGoogleFormConfig,
  pushLeadToGoogleForm,
  type SheetStatus,
} from "@/lib/contact/google-form";
import type { ContactFormState } from "./contact-state";

/**
 * Server Action invoqué depuis le `<form action={...}>` côté client.
 *
 * Pipeline :
 *  1. Détection honeypot (champ `website` rempli ou absent → bot, on simule un succès)
 *  2. Parse + validate via Zod
 *  3. Rate-limit Upstash (5/h/IP) — silently disabled si pas configuré
 *  4. Enregistrement dans le Google Sheet de l'agence via son Google Form (non bloquant)
 *     + push HubSpot (optionnel), en parallèle
 *  5. Envoi email Resend (obligatoire), qui annonce si le Sheet a bien reçu la demande
 *  6. Retourne le nouvel état du form
 */
export async function submitContactForm(
  _prevState: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  // 1. Honeypot rempli ou absent → on simule un succès silencieux (le bot ne saura jamais)
  if (isHoneypotTriggered(formData)) {
    return { status: "success", submittedAt: Date.now() };
  }

  // 2. Parse + validate
  const raw = {
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    eventType: formData.get("eventType"),
    eventDate: formData.get("eventDate"),
    guestCount: formData.get("guestCount"),
    reception: formData.get("reception"),
    services: formData.getAll("services"),
    message: formData.get("message"),
    consent: formData.get("consent"),
    website: formData.get("website"),
  };

  // Un champ absent du FormData (select désactivé, champ non rendu) donne `null` :
  // on le traite comme « absent » pour que les champs facultatifs restent valides.
  const parsed = ContactFormSchema.safeParse(nullToUndefined(raw));

  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors as ContactFormErrors;
    return {
      status: "error",
      errors: flat,
      generalError: "Merci de corriger les champs signalés.",
      values: readSubmittedValues(formData),
    };
  }

  // 3. Rate-limit par IP (ou fallback "anonymous" si pas d'header)
  const headersList = await headers();
  const ip =
    headersList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headersList.get("x-real-ip") ||
    "anonymous";

  const rl = await checkContactRateLimit(ip);
  if (!rl.success) {
    return {
      status: "rate_limited",
      generalError:
        "Trop de soumissions depuis votre adresse. Réessayez dans une heure ou contactez-nous par téléphone.",
      values: readSubmittedValues(formData),
    };
  }

  // 4. Sheet + CRM en parallèle. Aucun des deux ne bloque l'envoi de l'e-mail.
  const [sheetResult, hubspotResult] = await Promise.allSettled([
    saveToSheet(parsed.data),
    pushLeadToHubspot(parsed.data),
  ]);
  const sheetStatus: SheetStatus = sheetResult.status === "fulfilled" ? sheetResult.value : "failed";

  // 5. E-mail à l'agence, avec l'état de l'enregistrement dans le Sheet.
  // L'email est obligatoire. Si Resend échoue, on remonte une erreur.
  try {
    await sendLeadEmail(parsed.data, {
      status: sheetStatus,
      sheetUrl: process.env.GOOGLE_SHEET_URL,
    });
  } catch (error) {
    console.error("[contact] Resend a échoué :", error);
    return {
      status: "error",
      generalError:
        "Impossible d'envoyer votre message pour l'instant. Merci de nous contacter par téléphone.",
      values: readSubmittedValues(formData),
    };
  }

  // HubSpot est optionnel : on log mais on n'échoue pas
  if (hubspotResult.status === "rejected") {
    console.error("[contact] HubSpot a échoué (non bloquant) :", hubspotResult.reason);
  }

  return { status: "success", submittedAt: Date.now() };
}

/** Enregistre la demande dans le Sheet ; une configuration invalide compte comme un échec. */
async function saveToSheet(data: ContactFormData): Promise<SheetStatus> {
  try {
    return await pushLeadToGoogleForm(data, parseGoogleFormConfig(process.env));
  } catch (error) {
    console.error("[contact] Configuration Google Form invalide :", error);
    return "failed";
  }
}
