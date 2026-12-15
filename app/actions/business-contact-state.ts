import type { BusinessLeadErrors } from "@/lib/contact/business-schema";
import type { SubmittedValues } from "@/lib/contact/form-data";

export type BusinessLeadState = {
  status: "idle" | "success" | "error" | "rate_limited";
  errors?: BusinessLeadErrors;
  generalError?: string;
  submittedAt?: number;
  /** Saisie du visiteur, renvoyée avec toute erreur pour préremplir le formulaire. */
  values?: SubmittedValues;
};

export const INITIAL_BUSINESS_STATE: BusinessLeadState = { status: "idle" };
