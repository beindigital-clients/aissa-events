"use server";

import { headers } from "next/headers";
import {
  BusinessLeadSchema,
  type BusinessLeadErrors,
} from "@/lib/contact/business-schema";
import { checkContactRateLimit } from "@/lib/contact/rate-limit";
import {
  isHoneypotTriggered,
  nullToUndefined,
  readSubmittedValues,
} from "@/lib/contact/form-data";
import { sendBusinessLeadEmail } from "@/lib/contact/resend";
import { pushBusinessLeadToHubspot } from "@/lib/contact/hubspot";
import { pushBusinessLeadToHub } from "@/lib/hub";
import type { BusinessLeadState } from "./business-contact-state";

/**
 * Server Action du formulaire de qualification B2B (page Entreprises).
 *
 * Même pipeline que le formulaire de contact générique :
 *  1. Honeypot (`website` rempli ou absent → bot, succès simulé)
 *  2. Parse + validation Zod (champs obligatoires : coordonnées, type, effectif,
 *     période, budget)
 *  3. Rate-limit Upstash (5/h/IP) — partagé avec le contact générique
 *  4. Envoi email Resend (obligatoire) vers contact@aissaevents.com
 *  5. Push HubSpot (optionnel — n'échoue pas si absent)
 *  6. Copie vers l'application de gestion (optionnel — n'échoue pas si absente)
 */
export async function submitBusinessForm(
  _prevState: BusinessLeadState,
  formData: FormData,
): Promise<BusinessLeadState> {
  // 1. Honeypot rempli ou absent → succès silencieux
  if (isHoneypotTriggered(formData)) {
    return { status: "success", submittedAt: Date.now() };
  }

  // 2. Parse
  const raw = {
    company: formData.get("company"),
    sector: formData.get("sector"),
    contactName: formData.get("contactName"),
    role: formData.get("role"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    eventType: formData.get("eventType"),
    headcount: formData.get("headcount"),
    period: formData.get("period"),
    location: formData.get("location"),
    schedule: formData.get("schedule"),
    services: formData.getAll("services").map(String),
    budget: formData.get("budget"),
    objective: formData.get("objective"),
    notes: formData.get("notes"),
    pack: formData.get("pack"),
    consent: formData.get("consent"),
    website: formData.get("website"),
  };

  // Un champ absent du FormData (select désactivé, champ non rendu) donne `null` :
  // on le traite comme « absent » pour que les champs facultatifs restent valides.
  const parsed = BusinessLeadSchema.safeParse(nullToUndefined(raw));

  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors as BusinessLeadErrors;
    return {
      status: "error",
      errors: flat,
      generalError: "Merci de corriger les champs signalés.",
      values: readSubmittedValues(formData),
    };
  }

  // 3. Rate-limit par IP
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
        "Trop de demandes depuis votre adresse. Réessayez dans une heure ou appelez-nous.",
      values: readSubmittedValues(formData),
    };
  }

  // 4. Email (obligatoire) + CRM (optionnel) en parallèle
  const [emailResult, hubspotResult, hubResult] = await Promise.allSettled([
    sendBusinessLeadEmail(parsed.data),
    pushBusinessLeadToHubspot(parsed.data),
    pushBusinessLeadToHub(parsed.data),
  ]);

  if (hubResult.status === "rejected") {
    console.error("[business] Application de gestion injoignable (non bloquant) :", hubResult.reason);
  }

  if (emailResult.status === "rejected") {
    console.error("[business] Resend a échoué :", emailResult.reason);
    return {
      status: "error",
      generalError:
        "Impossible d'envoyer votre demande pour l'instant. Merci de nous contacter par téléphone.",
      values: readSubmittedValues(formData),
    };
  }

  if (hubspotResult.status === "rejected") {
    console.error("[business] HubSpot a échoué (non bloquant) :", hubspotResult.reason);
  }

  return { status: "success", submittedAt: Date.now() };
}
