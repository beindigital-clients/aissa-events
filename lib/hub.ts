import "server-only";

import { createHash } from "node:crypto";

import type { BusinessLeadData } from "./contact/business-schema";
import type { ContactFormData } from "./contact/schema";

/**
 * Transmet les demandes du site à l'application de gestion (dossier `hub/`).
 *
 * Variables d'env requises :
 *  - HUB_INTAKE_URL    adresse complète de réception, terminée par `/site/demande`
 *  - HUB_INTAKE_SECRET secret partagé, identique des deux côtés (32 caractères minimum)
 *
 * Si l'une des deux manque, rien n'est envoyé : l'email Resend reste la référence.
 * Une erreur ne contient jamais le contenu de la demande, seulement le motif technique.
 */
const TIMEOUT_MS = 3000;

interface HubRequest {
  /** Identifiant stable : deux envois identiques ne créent qu'une demande. */
  externalId: string;
  source: "site" | "entreprise" | "whatsapp";
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  eventType?: string;
  eventDate?: string;
  guests?: string;
  message: string;
  details?: { label: string; value: string }[];
  conversation?: string;
  reply?: string;
}

async function sendToHub(request: HubRequest): Promise<{ sent: boolean }> {
  const url = process.env.HUB_INTAKE_URL;
  const secret = process.env.HUB_INTAKE_SECRET;
  if (!url || !secret) return { sent: false };

  let status: number;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
  } catch (error) {
    // Le message d'origine peut citer la requête : on ne garde que la nature de l'erreur.
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new Error(timedOut ? "Hub : délai dépassé" : "Hub : connexion impossible");
  }
  if (status !== 200 && status !== 201) throw new Error(`Hub : réponse ${status}`);
  return { sent: true };
}

/** Même contenu le même jour (double clic, nouvel essai après une erreur) : même identifiant. */
function fingerprint(source: string, data: object): string {
  const day = new Date().toISOString().slice(0, 10);
  return `${source}:${createHash("sha256").update(JSON.stringify([day, data])).digest("hex")}`;
}

function filledDetails(rows: [label: string, value: string | undefined][]) {
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}

/** Formulaire de contact général. */
export async function pushLeadToHub(data: ContactFormData): Promise<{ sent: boolean }> {
  return sendToHub({
    externalId: fingerprint("contact", data),
    source: "site",
    name: `${data.firstName} ${data.lastName}`,
    email: data.email,
    phone: data.phone || undefined,
    eventType: data.eventType,
    eventDate: data.eventDate || undefined,
    message: data.message,
    details: filledDetails([["Politique de confidentialité", "Acceptée"]]),
  });
}

/** Formulaire de la page Entreprises. */
export async function pushBusinessLeadToHub(data: BusinessLeadData): Promise<{ sent: boolean }> {
  const message = [
    data.objective && `Objectif principal : ${data.objective}`,
    data.notes && `Informations complémentaires : ${data.notes}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return sendToHub({
    externalId: fingerprint("entreprise", data),
    source: "entreprise",
    name: data.contactName,
    company: data.company,
    email: data.email,
    phone: data.phone,
    eventType: data.eventType,
    eventDate: data.period,
    guests: data.headcount,
    message: message || "Demande envoyée sans message. Les précisions figurent dans la fiche.",
    details: filledDetails([
      ["Secteur d'activité", data.sector],
      ["Fonction", data.role],
      ["Lieu souhaité", data.location],
      ["Horaires et durée", data.schedule],
      ["Prestations souhaitées", data.services?.filter(Boolean).join(", ")],
      ["Budget prévisionnel", data.budget],
      ["Pack choisi", data.pack],
      ["Politique de confidentialité", "Acceptée"],
    ]),
  });
}

/** Message WhatsApp reçu, avec la réponse de l'assistante si elle est partie. */
export async function pushWhatsAppToHub(message: {
  messageId: string;
  phone: string;
  name: string | null;
  text: string;
  reply: string | null;
}): Promise<{ sent: boolean }> {
  // Les identifiants de Meta tiennent en moins de 200 caractères ; on s'en assure sans risquer un doublon.
  const id = createHash("sha256").update(message.messageId).digest("hex");
  return sendToHub({
    externalId: `whatsapp:${id}`,
    source: "whatsapp",
    name: message.name?.trim().slice(0, 120) || `+${message.phone}`,
    phone: `+${message.phone}`,
    message: message.text.trim().slice(0, 10_000) || "Message sans texte",
    conversation: message.phone,
    reply: message.reply?.trim().slice(0, 6000) || undefined,
  });
}
