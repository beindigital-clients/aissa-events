import { z } from "zod";
import { PHONE_INVALID_MESSAGE, isPhoneLike } from "./phone";
import { requiredString } from "./required-string";
import { SINGLE_LINE_MESSAGE, isSingleLine } from "./single-line";

/**
 * Schéma de validation du formulaire de qualification B2B (page Entreprises).
 *
 * Utilisé côté serveur (Server Action) ET côté client (affichage des erreurs).
 * Le champ `website` est un honeypot anti-bot : il doit RESTER vide.
 *
 * Champs obligatoires (directives cliente) : coordonnées (entreprise, contact,
 * email, téléphone), type d'événement, effectif, période et budget.
 */
const tooLong = (max: number) => `Trop long (${max} caractères maximum)`;

/** Champ court facultatif : une seule ligne, sans caractère de contrôle. */
const optionalString = (max: number) =>
  z
    .string()
    .trim()
    .max(max, tooLong(max))
    .refine(isSingleLine, SINGLE_LINE_MESSAGE)
    .optional()
    .or(z.literal(""));

/** Texte libre facultatif (zone multiligne) : les retours à la ligne sont permis. */
const optionalText = (max: number) =>
  z.string().trim().max(max, tooLong(max)).optional().or(z.literal(""));

/** Champ court obligatoire : une seule ligne, sans caractère de contrôle. */
const requiredLine = (requiredMessage: string, max: number) =>
  requiredString(requiredMessage)
    .max(max, "Trop long")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE);

export const BusinessLeadSchema = z.object({
  // — Coordonnées (obligatoires) —
  company: requiredLine("Nom de l'entreprise requis", 120),
  sector: optionalString(120),
  contactName: requiredLine("Nom du contact requis", 120),
  role: optionalString(120),
  email: requiredString("Email requis")
    .max(160, "Email trop long")
    .email("Email invalide"),
  phone: requiredString("Téléphone requis")
    .max(40, "Numéro trop long")
    .refine((value) => value === "" || value.length > 40 || isPhoneLike(value), PHONE_INVALID_MESSAGE),

  // — Événement (type / effectif / période obligatoires) —
  eventType: requiredLine("Type d'événement requis", 120),
  headcount: requiredLine("Nombre de participants requis", 60),
  period: requiredLine("Date ou période requise", 120),
  location: optionalString(160),
  schedule: optionalString(160),

  // — Prestations (multi-choix, optionnel) —
  services: z
    .array(z.string().trim().max(80, tooLong(80)).refine(isSingleLine, SINGLE_LINE_MESSAGE))
    .max(30, "Trop de prestations sélectionnées")
    .optional(),

  // — Budget (obligatoire) —
  budget: requiredLine("Budget prévisionnel requis", 120),

  // — Contexte (optionnel) —
  objective: optionalText(2000),
  notes: optionalText(4000),

  // — Pack d'origine (rempli automatiquement quand on vient d'une carte pack) —
  pack: optionalString(120),

  // — Consentement RGPD (obligatoire) —
  consent: z
    .union([z.literal("on"), z.literal("true"), z.literal(true)], {
      message: "Vous devez accepter la politique de confidentialité",
    })
    .transform(() => true),

  // — Honeypot — doit rester vide —
  website: z.string().max(0, "Bot détecté").optional().or(z.literal("")),
});

export type BusinessLeadData = z.infer<typeof BusinessLeadSchema>;

/** Erreurs sérialisées `{ champ: ["message1", …] }`. */
export type BusinessLeadErrors = Partial<Record<keyof BusinessLeadData, string[]>>;
