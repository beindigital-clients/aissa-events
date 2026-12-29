import { z } from "zod";
import { RECEPTION_OPTIONS, SERVICE_OPTIONS } from "./options";
import { PHONE_INVALID_MESSAGE, isPhoneLike } from "./phone";
import { requiredString } from "./required-string";
import { SINGLE_LINE_MESSAGE, isSingleLine } from "./single-line";

/** Vrai si `AAAA-MM-JJ` désigne un jour qui existe (refuse le 30 février). */
function isRealDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Schema de validation du formulaire de contact.
 * Utilisé côté serveur (Server Action) ET côté client (affichage des erreurs).
 *
 * Le champ `website` est un honeypot anti-bot : il doit RESTER vide.
 * Les bots remplissent tous les champs, on les détecte comme ça.
 */
export const ContactFormSchema = z.object({
  firstName: requiredString("Prénom requis")
    .max(80, "Prénom trop long")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE),
  lastName: requiredString("Nom requis")
    .max(80, "Nom trop long")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE),
  email: requiredString("Email requis")
    .max(160, "Email trop long")
    .email("Email invalide"),
  phone: z
    .string()
    .trim()
    .max(40, "Téléphone trop long")
    .refine((value) => value === "" || value.length > 40 || isPhoneLike(value), PHONE_INVALID_MESSAGE)
    .optional()
    .or(z.literal("")),
  eventType: requiredString("Type d'événement requis")
    .max(120, "Type d'événement trop long")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE),
  eventDate: requiredString("Date requise")
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide")
    .refine(isRealDate, "Date invalide"),
  guestCount: requiredString("Nombre de personnes requis")
    .max(40, "Nombre de personnes trop long")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE),
  reception: z
    .enum(RECEPTION_OPTIONS, { error: "Choix invalide" })
    .optional()
    .or(z.literal("").transform(() => undefined)),
  services: z
    .array(z.enum(SERVICE_OPTIONS, { error: "Prestation invalide" }))
    .refine((list) => new Set(list).size === list.length, "Prestation en double")
    .default([]),
  message: z
    .string()
    .trim()
    .max(5000, "Message trop long (5000 caractères maximum)")
    .optional()
    .or(z.literal("")),
  consent: z
    .union([z.literal("on"), z.literal("true"), z.literal(true)], {
      message: "Vous devez accepter la politique de confidentialité",
    })
    .transform(() => true),
  // Honeypot — doit rester vide
  website: z
    .string()
    .max(0, "Bot détecté")
    .optional()
    .or(z.literal("")),
});

export type ContactFormData = z.infer<typeof ContactFormSchema>;

/**
 * Sérialise les erreurs Zod en `{ champ: ["message1", "message2"] }`.
 */
export type ContactFormErrors = Partial<Record<keyof ContactFormData, string[]>>;
