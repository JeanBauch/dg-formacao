"use client";

import {
  CheckboxField,
  FormError,
  SubmitButton,
  TextField,
} from "../auth/fields";
import { texts } from "./texts";
import { useInviteStaff } from "./use-invite-staff";

// The invite form (Convite): the person's name and e-mail, and the staff roles,
// at least one. The browser fills in neither field, as they are another
// person's. An e-mail that already has an account is said at its field.
export function InviteForm() {
  const invite = useInviteStaff();
  return (
    <form onSubmit={invite.submit} className="flex flex-col gap-4">
      <TextField label={texts.invite.name} name="name" autoComplete="off" />
      <TextField
        label={texts.invite.email}
        name="email"
        type="email"
        autoComplete="off"
        error={invite.emailError}
      />
      <fieldset className="flex flex-col gap-2">
        <legend>{texts.invite.roles}</legend>
        <CheckboxField
          label={texts.invite.instructor}
          name="roles"
          value="instructor"
        />
        <CheckboxField label={texts.invite.admin} name="roles" value="admin" />
      </fieldset>
      <p role="status">{invite.status}</p>
      <FormError message={invite.formError} />
      <SubmitButton
        label={texts.invite.submit}
        busyLabel={texts.invite.submitting}
        busy={invite.busy}
        enabled={invite.canSubmit}
      />
    </form>
  );
}
