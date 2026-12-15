import type { ContactFormErrors } from "@/lib/contact/schema";
import type { SubmittedValues } from "@/lib/contact/form-data";

export type ContactFormState = {
  status: "idle" | "success" | "error" | "rate_limited";
  errors?: ContactFormErrors;
  generalError?: string;
  submittedAt?: number;
  /** Saisie du visiteur, renvoyée avec toute erreur pour préremplir le formulaire. */
  values?: SubmittedValues;
};

export const INITIAL_CONTACT_STATE: ContactFormState = { status: "idle" };
