"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type { SubmittedValues } from "@/lib/contact/form-data";
import { visibleErrors } from "@/lib/contact/visible-errors";

/**
 * Primitives de champ partagées par les deux formulaires de la section contact
 * (particulier + professionnel). Même rendu que l'existant ; `idPrefix` évite les
 * collisions d'`id` puisque les deux formulaires cohabitent sur la page d'accueil.
 */

/**
 * Saisie du visiteur renvoyée par la Server Action après un échec.
 *
 * React 19 réinitialise le formulaire après chaque action, même en erreur : les
 * champs étant non contrôlés, ils reviendraient vides. Le formulaire fournit les
 * valeurs renvoyées par le serveur via ce contexte, et chaque champ les reprend
 * en `defaultValue` (la valeur restaurée par la réinitialisation).
 */
const FieldValuesContext = createContext<SubmittedValues | undefined>(undefined);
export const FieldValuesProvider = FieldValuesContext.Provider;

/** Dernière valeur saisie pour ce champ (ou `undefined` au premier affichage). */
export function useFieldValue(name: string): string | undefined {
  return useContext(FieldValuesContext)?.[name]?.[0];
}

/** Toutes les valeurs saisies pour un champ à choix multiples (cases à cocher). */
export function useFieldValues(name: string): string[] {
  return useContext(FieldValuesContext)?.[name] ?? [];
}

const NO_FIELDS: ReadonlySet<string> = new Set();

/**
 * Erreurs de validation encore affichées (R3-INT-003). Le serveur renvoie les erreurs
 * de tout l'envoi : sans ce hook, elles restent à l'écran après correction, jusqu'au
 * prochain envoi. `onChange` va sur le `<form>` : la modification d'un champ retire
 * son erreur (voir `visibleErrors` pour la règle). Un nouvel envoi renvoie un nouvel
 * `state`, donc repart de zéro.
 */
export function useClearableErrors(state: {
  status: string;
  errors?: Partial<Record<string, string[] | undefined>>;
  generalError?: string;
}) {
  const [cleared, setCleared] = useState<{
    state: unknown;
    names: ReadonlySet<string>;
  }>({ state, names: NO_FIELDS });
  const names = cleared.state === state ? cleared.names : NO_FIELDS;

  const onChange = (event: FormEvent<HTMLFormElement>) => {
    const name = (event.target as HTMLInputElement).name;
    if (!name) return;
    setCleared((previous) => {
      const base = previous.state === state ? previous.names : NO_FIELDS;
      return base.has(name) ? previous : { state, names: new Set(base).add(name) };
    });
  };

  return { ...visibleErrors(state, names), onChange };
}

/**
 * Gestion du focus après chaque envoi (INT-006) : sur erreur, le focus va sur le
 * premier champ invalide (le message général, en haut du formulaire, peut être hors
 * écran) ; sur succès, il va sur le message de confirmation. Sans cela le focus
 * retombe sur `body` et un visiteur au clavier ou au lecteur d'écran est perdu.
 * `state` change à chaque envoi, ce qui relance l'effet même pour une 2e erreur.
 */
export function useFocusAfterSubmit({
  state,
  isSuccess,
  hasFieldErrors,
  formRef,
  successRef,
}: {
  state: unknown;
  isSuccess: boolean;
  hasFieldErrors: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  successRef: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    // Un envoi lent (e-mail, CRM) peut finir quand le visiteur est déjà ailleurs :
    // on ne reprend le focus que s'il est libre (body) ou encore dans le formulaire.
    const active = document.activeElement;
    const focusIsFree =
      !active || active === document.body || Boolean(formRef.current?.contains(active));
    if (!focusIsFree) return;
    if (isSuccess) {
      successRef.current?.focus();
    } else if (hasFieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state, isSuccess, hasFieldErrors, formRef, successRef]);
}

type InputMode =
  | "text"
  | "email"
  | "tel"
  | "numeric"
  | "decimal"
  | "search"
  | "url"
  | "none";

const inputClass =
  "w-full scroll-mt-28 border-b border-ink bg-transparent py-3 font-sans text-[15px] text-ink placeholder:italic placeholder:text-muted-ink focus-visible:border-bordeaux focus-visible:shadow-[0_1px_0_0_var(--bordeaux)] focus-visible:outline-hidden aria-invalid:border-bordeaux aria-invalid:shadow-[0_1px_0_0_var(--bordeaux)]";

export function FieldLabel({
  children,
  htmlFor,
}: {
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-2 block font-mono text-[9px] uppercase tracking-[0.22em] text-muted-ink"
    >
      {children}
    </label>
  );
}

export function TextField({
  idPrefix,
  name,
  label,
  type = "text",
  placeholder,
  required,
  error,
  autoComplete,
  inputMode,
}: {
  idPrefix: string;
  name: string;
  label: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
  error?: string;
  autoComplete?: string;
  inputMode?: InputMode;
}) {
  const id = `${idPrefix}-${name}`;
  const defaultValue = useFieldValue(name);
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <input
        id={id}
        name={name}
        type={type}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClass}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[12px] text-bordeaux">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextAreaField({
  idPrefix,
  name,
  label,
  rows = 3,
  placeholder,
  required,
  minLength,
  maxLength,
  error,
}: {
  idPrefix: string;
  name: string;
  label: string;
  rows?: number;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  error?: string;
}) {
  const id = `${idPrefix}-${name}`;
  const defaultValue = useFieldValue(name);
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <textarea
        id={id}
        name={name}
        rows={rows}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        placeholder={placeholder}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`min-h-[110px] resize-y ${inputClass}`}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[12px] text-bordeaux">
          {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  idPrefix,
  name,
  label,
  options,
  required,
  error,
  placeholder = "Sélectionnez",
}: {
  idPrefix: string;
  name: string;
  label: string;
  options: string[];
  required?: boolean;
  error?: string;
  placeholder?: string;
}) {
  const id = `${idPrefix}-${name}`;
  const defaultValue = useFieldValue(name);
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <select
        // React ne met pas à jour la sélection par défaut d'un <select> quand
        // `defaultValue` change après le premier rendu : la réinitialisation du
        // formulaire la ramènerait à « Sélectionnez ». La clé remonte la liste
        // avec la bonne option.
        key={defaultValue ?? ""}
        id={id}
        name={name}
        required={required}
        defaultValue={defaultValue ?? ""}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="w-full scroll-mt-28 appearance-none border-b border-ink bg-transparent py-3 pr-8 font-sans text-[15px] text-ink focus-visible:border-bordeaux focus-visible:shadow-[0_1px_0_0_var(--bordeaux)] focus-visible:outline-hidden aria-invalid:border-bordeaux aria-invalid:shadow-[0_1px_0_0_var(--bordeaux)]"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath fill='none' stroke='%232C1F33' stroke-width='1' d='M1 1.5l5 5 5-5'/%3E%3C/svg%3E\")",
          backgroundRepeat: "no-repeat",
          backgroundPosition: "right 4px center",
        }}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[12px] text-bordeaux">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Groupe de choix : une seule réponse (boutons radio) ou plusieurs (cases à cocher).
 * Un `<fieldset>` + `<legend>` annonce la question aux lecteurs d'écran.
 */
export function ChoiceGroupField({
  idPrefix,
  name,
  label,
  options,
  multiple = false,
  error,
}: {
  idPrefix: string;
  name: string;
  label: string;
  options: readonly string[];
  multiple?: boolean;
  error?: string;
}) {
  const id = `${idPrefix}-${name}`;
  const selected = useFieldValues(name);
  return (
    <fieldset
      aria-describedby={error ? `${id}-error` : undefined}
      className="m-0 min-w-0 border-0 p-0"
    >
      <legend className="mb-3 block font-mono text-[9px] uppercase tracking-[0.22em] text-muted-ink">
        {label}
      </legend>
      <div className="space-y-2.5">
        {options.map((option, index) => {
          const optionId = `${id}-${index}`;
          return (
            <label
              key={`${option}-${selected.includes(option)}`}
              htmlFor={optionId}
              className="flex cursor-pointer items-start gap-3 text-[14px] leading-[1.45] text-ink"
            >
              <input
                id={optionId}
                type={multiple ? "checkbox" : "radio"}
                name={name}
                value={option}
                defaultChecked={selected.includes(option)}
                // L'état invalide se pose sur la première option seulement : le focus
                // après erreur (`useFocusAfterSubmit`) la retrouve, sans que le lecteur
                // d'écran annonce « invalide » pour chaque option du groupe.
                aria-invalid={(index === 0 && Boolean(error)) || undefined}
                className="mt-0.5 size-4 shrink-0 cursor-pointer accent-bordeaux"
              />
              <span>{option}</span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[12px] text-bordeaux">
          {error}
        </p>
      )}
    </fieldset>
  );
}
