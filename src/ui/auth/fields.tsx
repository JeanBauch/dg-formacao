"use client";

import { useId, useState } from "react";
import { texts } from "./texts";

// The fields of the sign-up, the sign-in, the user's page and the backoffice's
// invite, functional and with no theme of their own until the design system
// of R1. Each field has its label, shows the focus, and links its error to
// itself: the error is the field's description, and the field is marked
// invalid while it has one (WCAG 2.1 AA).

const inputClass =
  "rounded border border-current bg-transparent px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2";
const checkboxClass =
  "accent-primary focus-visible:outline-2 focus-visible:outline-offset-2";
const errorClass = "text-sm text-destructive";

// The ids a field is described by, or none.
function describedBy(...ids: (string | false | undefined)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}

// The id of the element that shows a refusal's message elsewhere, about this
// field among others, as a refused sign-in's, which names none of them: the
// field is then marked and described as with an error of its own.
type RefusalMessageId = { refusalMessageId?: string };

type TextFieldProps = RefusalMessageId & {
  label: string;
  name: string;
  type?: "text" | "email";
  autoComplete: string;
  error?: string | null;
};

export function TextField({
  label,
  name,
  type = "text",
  autoComplete,
  error,
  refusalMessageId,
}: TextFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        required
        autoComplete={autoComplete}
        aria-invalid={error || refusalMessageId ? true : undefined}
        aria-describedby={describedBy(!!error && errorId, refusalMessageId)}
        className={inputClass}
      />
      {error && (
        <p id={errorId} className={errorClass}>
          {error}
        </p>
      )}
    </div>
  );
}

type PasswordFieldProps = RefusalMessageId & {
  label: string;
  autoComplete: "current-password" | "new-password";
  error?: string | null;
  // A text about the password as it is typed, read along with the field.
  hint?: string;
  onInput?: (password: string) => void;
};

// A password field, with "Mostrar senha" to read what was typed.
export function PasswordField({
  label,
  autoComplete,
  error,
  hint,
  onInput,
  refusalMessageId,
}: PasswordFieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name="password"
        type={shown ? "text" : "password"}
        required
        autoComplete={autoComplete}
        aria-invalid={error || refusalMessageId ? true : undefined}
        aria-describedby={describedBy(
          hint !== undefined && hintId,
          !!error && errorId,
          refusalMessageId,
        )}
        onChange={(event) => onInput?.(event.target.value)}
        className={inputClass}
      />
      {hint !== undefined && (
        <p id={hintId} aria-live="polite" className="text-sm">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={errorClass}>
          {error}
        </p>
      )}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
          className={checkboxClass}
        />
        {texts.password.show}
      </label>
    </div>
  );
}

type CheckboxFieldProps = {
  label: string;
  name: string;
  // What the form sends when it is checked, for checkboxes that share a name;
  // without it, the browser's "on".
  value?: string;
  // Required for the form to go on, though only the server refuses it, with
  // its own message.
  required?: boolean;
  error?: string | null;
};

export function CheckboxField({
  label,
  name,
  value,
  required,
  error,
}: CheckboxFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <input
          id={id}
          name={name}
          value={value}
          type="checkbox"
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(!!error && errorId)}
          className={checkboxClass}
        />
        <label htmlFor={id}>{label}</label>
      </div>
      {error && (
        <p id={errorId} className={errorClass}>
          {error}
        </p>
      )}
    </div>
  );
}

type SubmitButtonProps = {
  label: string;
  busyLabel: string;
  busy: boolean;
  enabled: boolean;
};

export function SubmitButton({
  label,
  busyLabel,
  busy,
  enabled,
}: SubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={!enabled}
      className="self-start rounded border border-current px-3 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
    >
      {busy ? busyLabel : label}
    </button>
  );
}

// A message about the whole form, read out as soon as it appears. Its `id` lets
// the fields it is about point at it.
export function FormError({
  message,
  id,
}: {
  message: string | null;
  id?: string;
}) {
  return message ? (
    <p id={id} role="alert" className={errorClass}>
      {message}
    </p>
  ) : null;
}
