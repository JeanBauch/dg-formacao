import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { forgotPasswordPagePath } from "@/domain/auth";
import { SignInAgainNotice } from "@/ui/auth/sign-in-again-notice";
import { SignInForm } from "@/ui/auth/sign-in-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.signIn.title };

// Written out, not taken from Next's generated `PageProps`: the lint runs on a
// checkout where that type does not exist yet.
type SearchParams = Promise<{
  expirada?: string | string[];
  reauth?: string | string[];
}>;

// The sign-in page (/entrar). It is static but for the notice of why to sign in
// again, which streams in once the address has been read: the form reads its
// `retorno` only when it is sent.
export default function SignInPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.signIn.title}</h1>
      <Suspense>
        <SignInAgain searchParams={searchParams} />
      </Suspense>
      <SignInForm />
      <p>
        <Link href={forgotPasswordPagePath} className="underline">
          {texts.signIn.forgotPasswordLink}
        </Link>
      </p>
      <p>
        {texts.signIn.signUpPrompt}{" "}
        <Link href="/cadastro" className="underline">
          {texts.signIn.signUpLink}
        </Link>
      </p>
    </>
  );
}

// Why the person is asked to sign in again, when a page brought them here for
// it: a session no longer valid (`expirada`), or the staff's new sign-in
// (`reauth`), for a staff session past its 12 hours (A4.9) or a sign-in too
// old for an invite (A4.4). The notice also has the header read the session
// again (C3.2).
async function SignInAgain({ searchParams }: { searchParams: SearchParams }) {
  const { expirada, reauth } = await searchParams;
  if (expirada !== undefined) return <SignInAgainNotice reason="expired" />;
  if (reauth !== undefined) return <SignInAgainNotice reason="reauth" />;
  return null;
}
