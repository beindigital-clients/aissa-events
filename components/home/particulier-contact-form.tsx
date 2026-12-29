"use client";

import { useActionState, useRef } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { renderInlineItalic } from "@/lib/sanity/text";
import { submitContactForm } from "@/app/actions/contact";
import { withSubmitFallback } from "@/lib/contact/safe-action";
import {
  INITIAL_CONTACT_STATE,
  type ContactFormState,
} from "@/app/actions/contact-state";
import {
  FieldValuesProvider,
  useFocusAfterSubmit,
  useClearableErrors,
  TextField,
  TextAreaField,
  SelectField,
  ChoiceGroupField,
} from "./contact-fields";
import { RECEPTION_OPTIONS, SERVICE_OPTIONS } from "@/lib/contact/options";
import {
  DEFAULT_PARTICULIER_SUCCESS_MESSAGE,
  DEFAULT_SUCCESS_TITLE,
} from "./contact-defaults";
import type { HomePageQueryResult } from "@/sanity.types";

const submitWithFallback = withSubmitFallback(submitContactForm);

type ContactData = NonNullable<HomePageQueryResult>["contact"];

const PREFIX = "contact";

/**
 * Formulaire destiné aux particuliers (mariage, anniversaire, baptême, henné…).
 * Circuit inchangé : `submitContactForm` → email Resend + contact HubSpot.
 */
export function ParticulierContactForm({ data }: { data?: ContactData }) {
  const [state, formAction, pending] = useActionState<ContactFormState, FormData>(
    submitWithFallback,
    INITIAL_CONTACT_STATE,
  );

  const formEyebrow = data?.formEyebrow;
  const formTitle = data?.formTitle;
  const formEventTypes = data?.formEventTypes ?? [];
  const formSubmitLabel = data?.formSubmitLabel || "Envoyer mon projet";
  const formSuccessTitle = data?.formSuccessTitle || DEFAULT_SUCCESS_TITLE;
  const formSuccessMessage =
    data?.formSuccessMessage || DEFAULT_PARTICULIER_SUCCESS_MESSAGE;

  const isSuccess = state.status === "success";
  const {
    field: err,
    hasFieldErrors,
    generalError,
    onChange: clearEditedFieldError,
  } = useClearableErrors(state);

  const formRef = useRef<HTMLFormElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  useFocusAfterSubmit({ state, isSuccess, hasFieldErrors, formRef, successRef });

  return (
    <FieldValuesProvider value={state.values}>
      {(formEyebrow || formTitle) && (
        <div className="mb-8 border-b border-[var(--rule)] pb-6">
          {formEyebrow && (
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.28em] text-bordeaux">
              {formEyebrow}
            </p>
          )}
          {formTitle && (
            <p
              className="font-serif text-[24px] italic leading-[1.2]"
              style={{ fontWeight: 400 }}
            >
              {renderInlineItalic(formTitle)}
            </p>
          )}
        </div>
      )}

      {isSuccess ? (
        <div
          ref={successRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-[var(--rule)] bg-cream p-10 text-center outline-none"
        >
          {formSuccessTitle && (
            <p className="mb-3 font-script text-[44px] text-bordeaux">
              {formSuccessTitle}
            </p>
          )}
          {formSuccessMessage && (
            <p className="text-[15px] text-ink-soft">{formSuccessMessage}</p>
          )}
        </div>
      ) : (
        <form
          ref={formRef}
          action={formAction}
          onChange={clearEditedFieldError}
          noValidate
          className="space-y-6"
        >
          {/* Honeypot — caché en CSS, ne doit jamais être rempli par un humain */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-[9999px] top-auto h-0 w-0 overflow-hidden"
          >
            <label htmlFor="contact-website">Site web (laisser vide)</label>
            <input
              id="contact-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              defaultValue=""
            />
          </div>

          {generalError && (
            <div
              role="alert"
              className="rounded-2xl border border-bordeaux/30 bg-bordeaux/5 px-5 py-4 text-[14px] text-bordeaux"
            >
              {generalError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              idPrefix={PREFIX}
              name="firstName"
              label="Prénom *"
              placeholder="Aïssa"
              required
              autoComplete="given-name"
              error={err("firstName")}
            />
            <TextField
              idPrefix={PREFIX}
              name="lastName"
              label="Nom *"
              placeholder="Dupont"
              required
              autoComplete="family-name"
              error={err("lastName")}
            />
          </div>
          <TextField
            idPrefix={PREFIX}
            name="email"
            type="email"
            label="Email *"
            placeholder="vous@exemple.com"
            required
            autoComplete="email"
            inputMode="email"
            error={err("email")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              idPrefix={PREFIX}
              name="phone"
              type="tel"
              label="Téléphone"
              placeholder="06 12 34 56 78"
              autoComplete="tel"
              inputMode="tel"
              error={err("phone")}
            />
            <SelectField
              idPrefix={PREFIX}
              name="eventType"
              label="Type d'événement *"
              options={formEventTypes}
              required
              error={err("eventType")}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              idPrefix={PREFIX}
              name="eventDate"
              type="date"
              label="Quelle date souhaitez-vous ? *"
              required
              error={err("eventDate")}
            />
            <TextField
              idPrefix={PREFIX}
              name="guestCount"
              label="Nombre de personnes, enfants compris *"
              placeholder="Ex. 40 à 50"
              required
              inputMode="text"
              error={err("guestCount")}
            />
          </div>
          <ChoiceGroupField
            idPrefix={PREFIX}
            name="reception"
            label="Comment souhaitez-vous accueillir vos invités ?"
            options={RECEPTION_OPTIONS}
            error={err("reception")}
          />
          <ChoiceGroupField
            idPrefix={PREFIX}
            name="services"
            label="En plus de la salle et du mobilier, quelles prestations vous intéressent ?"
            options={SERVICE_OPTIONS}
            multiple
            error={err("services")}
          />
          <TextAreaField
            idPrefix={PREFIX}
            name="message"
            label="Une précision à nous transmettre ?"
            maxLength={5000}
            placeholder="Votre projet, vos envies, une contrainte de date…"
            error={err("message")}
          />

          <label
            htmlFor="contact-consent"
            className="flex items-start gap-3 text-[12px] leading-[1.55] text-ink-soft"
          >
            <input
              id="contact-consent"
              name="consent"
              type="checkbox"
              required
              defaultChecked={Boolean(state.values?.consent?.length)}
              aria-invalid={Boolean(err("consent")) || undefined}
              aria-describedby={err("consent") ? "contact-consent-error" : undefined}
              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-bordeaux"
            />
            <span>
              J&apos;accepte que mes données soient utilisées pour répondre à ma
              demande, conformément à la{" "}
              <a
                href="/politique-confidentialite"
                className="underline underline-offset-2 hover:text-bordeaux"
              >
                politique de confidentialité
              </a>
              .
            </span>
          </label>
          {err("consent") && (
            <p id="contact-consent-error" className="-mt-3 text-[12px] text-bordeaux">
              {err("consent")}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="group mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-bordeaux px-7 py-4 font-sans text-[12px] font-medium uppercase tracking-[0.2em] text-cream transition-all hover:-translate-y-0.5 active:translate-y-0 hover:bg-bordeaux-deep disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
          >
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Envoi en cours…
              </>
            ) : (
              <>
                {formSubmitLabel}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>
      )}
    </FieldValuesProvider>
  );
}
