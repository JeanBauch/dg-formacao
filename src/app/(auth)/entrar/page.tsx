import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignInForm } from "@/ui/auth/sign-in-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.signIn.title };

// Written out, not taken from Next's generated `PageProps`: the lint runs on a
// checkout where that type does not exist yet.
type SearchParams = Promise<{
  expirada?: string | string[];
  reauth?: string | string[];
}>;

// The sign-in page (/entrar). It is static but for the notice of an expired
// session, which streams in once the address has been read: the form reads its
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
        <SessionExpiredNotice searchParams={searchParams} />
      </Suspense>
      <SignInForm />
      <p>
        <Link href="/esqueci-a-senha" className="underline">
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
// it: a session no longer valid (`expirada`), or a staff one past its 12
// hours (`reauth`, A4.9).
async function SessionExpiredNotice({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { expirada, reauth } = await searchParams;
  if (expirada === undefined && reauth === undefined) return null;
  return <p>{texts.signIn.sessionExpired}</p>;
}
