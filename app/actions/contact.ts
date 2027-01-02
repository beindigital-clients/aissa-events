"use server";

import { headers } from "next/headers";
import { ContactFormSchema, type ContactFormErrors } from "@/lib/contact/schema";
import { checkContactRateLimit } from "@/lib/contact/rate-limit";
import {
  isHoneypotTriggered,
  nullToUndefined,
  readSubmittedValues,
} from "@/lib/contact/form-data";
import { sendLeadEmail } from "@/lib/contact/resend";
import { pushLeadToHubspot } from "@/lib/contact/hubspot";
import { pushLeadToHub } from "@/lib/hub";
import type { ContactFormState } from "./contact-state";

/**
 * Server Action invoqué depuis le `<form action={...}>` côté client.
 *
 * Pipeline :
 *  1. Détection honeypot (champ `website` rempli ou absent → bot, on simule un succès)
 *  2. Parse + validate via Zod
 *  3. Rate-limit Upstash (5/h/IP) — silently disabled si pas configuré
 *  4. Envoi email Resend (obligatoire)
 *  5. Push HubSpot (optionnel — n'échoue pas si manquant)
 *  6. Copie vers l'application de gestion (optionnel — n'échoue pas si absente)
 *  7. Retourne le nouvel état du form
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

  // 4. Envoi email + push CRM en parallèle
  const [emailResult, hubspotResult, hubResult] = await Promise.allSettled([
    sendLeadEmail(parsed.data),
    pushLeadToHubspot(parsed.data),
    pushLeadToHub(parsed.data),
  ]);

  // Application de gestion : optionnelle, on log même si l'email échoue ensuite
  if (hubResult.status === "rejected") {
    console.error("[contact] Application de gestion injoignable (non bloquant) :", hubResult.reason);
  }

  // L'email est obligatoire. Si Resend échoue, on remonte une erreur.
  if (emailResult.status === "rejected") {
    console.error("[contact] Resend a échoué :", emailResult.reason);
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
