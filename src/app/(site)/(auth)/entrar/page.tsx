import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { forgotPasswordPagePath } from "@/domain/auth";
import { HeaderSessionRefresh } from "@/ui/auth/header-session-refresh";
import { SignInAgainNotice } from "@/ui/auth/sign-in-again-notice";
import { SignInForm } from "@/ui/auth/sign-in-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.signIn.title };

// Written out, not taken from Next's generated `PageProps`: the lint runs on a
// checkout where that type does not exist yet.
type SearchParams = Promise<{
  expirada?: string | string[];
  reauth?: string | string[];
  retorno?: string | string[];
}>;

// The sign-in page (/entrar). It is static but for the notice of why to sign in
// again and the header's new read of the session, which stream in once the
// address has been read: the form reads its `retorno` only when it is sent.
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
// old for an invite (A4.4). Every page that sends a person here, the edge
// without the session's cookie included, keeps the path to return to
// (`retorno`): with it, or with a notice, the header reads the session again
// (C3.2). The header's own "Entrar" has neither, and keeps its header (C3.3).
async function SignInAgain({ searchParams }: { searchParams: SearchParams }) {
  const { expirada, reauth, retorno } = await searchParams;
  const reason =
    expirada !== undefined ? "expired" : reauth !== undefined ? "reauth" : null;
  return (
    <>
      {(reason !== null || retorno !== undefined) && <HeaderSessionRefresh />}
      {reason !== null && <SignInAgainNotice reason={reason} />}
    </>
  );
}
