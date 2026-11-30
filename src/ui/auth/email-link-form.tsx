"use client";

import { FormError, SubmitButton, TextField } from "./fields";
import type { useEmailLinkForm } from "./use-email-link-form";

type EmailLinkFormProps = {
  form: ReturnType<typeof useEmailLinkForm>;
  labels: { email: string; submit: string; submitting: string };
};

// A form that asks for a link by e-mail: the e-mail it goes to, the status
// line, which says the request was taken, and the refusal, at the field or
// about the form.
export function EmailLinkForm({ form, labels }: EmailLinkFormProps) {
  return (
    <form onSubmit={form.submit} className="flex flex-col gap-4">
      <TextField
        label={labels.email}
        name="email"
        type="email"
        autoComplete="email"
        error={form.emailError}
      />
      <p role="status">{form.status}</p>
      <FormError message={form.formError} />
      <SubmitButton
        label={labels.submit}
        busyLabel={labels.submitting}
        busy={form.busy}
        enabled={form.canSubmit}
      />
    </form>
  );
}
