import Link from "next/link";
import { forgotPasswordPagePath } from "@/domain/auth";
import { texts } from "./texts";

// What "Redefinir senha" shows for a link that sets no password: expired,
// already used, or no link at all. The way is another one, which "Esqueci minha
// senha" sends (A3.6). It is read out as soon as it appears, as it takes the
// form's place when the form's own answer says so.
export function DeadResetLink() {
  return (
    <>
      <p role="alert">{texts.resetPassword.deadLink}</p>
      <p>
        <Link href={forgotPasswordPagePath} className="underline">
          {texts.resetPassword.forgotPasswordLink}
        </Link>
      </p>
    </>
  );
}
