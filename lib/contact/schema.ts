import { z } from "zod";
import { PHONE_INVALID_MESSAGE, isPhoneLike } from "./phone";
import { requiredString } from "./required-string";
import { SINGLE_LINE_MESSAGE, isSingleLine } from "./single-line";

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
  eventDate: z
    .string()
    .trim()
    .max(80, "Date trop longue")
    .refine(isSingleLine, SINGLE_LINE_MESSAGE)
    .optional()
    .or(z.literal("")),
  message: z
    .string({ error: "Message requis" })
    .trim()
    .min(10, "Message trop court (10 caractères minimum)")
    .max(5000, "Message trop long (5000 caractères maximum)"),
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
