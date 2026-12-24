import { texts } from "./texts";

// Why the person is asked to sign in again: a session no longer valid
// (`expired`), or the staff's new sign-in (`reauth`), whose session may still
// be valid, so its notice does not say it expired.
export function SignInAgainNotice({
  reason,
}: {
  reason: "expired" | "reauth";
}) {
  return (
    <p>
      {reason === "expired"
        ? texts.signIn.sessionExpired
        : texts.signIn.signInAgain}
    </p>
  );
}
