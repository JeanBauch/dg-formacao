import type { Metadata } from "next";
import { Suspense } from "react";
import { resetLinkRequirements } from "@/data/auth";
import { DeadResetLink } from "@/ui/auth/dead-reset-link";
import { ResetPasswordForm } from "@/ui/auth/reset-password-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.resetPassword.title };

// Written out, not taken from Next's generated `PageProps`: the lint runs on a
// checkout where that type does not exist yet.
type SearchParams = Promise<{
  token?: string | string[];
  error?: string | string[];
}>;

// "Redefinir senha" (/redefinir-senha), where a password reset's link takes
// its person, the invite's included (A4.16): with its token in the address, or
// with an `error` when Better Auth refuses the link. The title is in the static
// shell, and the form, or what stands in its place, streams in once the
// address and the link have been read.
export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.resetPassword.title}</h1>
      <Suspense
        fallback={<p className="min-h-64">{texts.resetPassword.loading}</p>}
      >
        <ResetPassword searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// The form asks what the link asks: the acceptance of an account that has not
// given it, and the account's shortest password (A4.15, A4.19). The token is
// the proof, as for the definition itself, so no session is read. A link that
// no longer sets a password, expired or used, gets the dead link's screen at
// once, as one Better Auth refused does.
async function ResetPassword({ searchParams }: { searchParams: SearchParams }) {
  const { token, error } = await searchParams;
  if (error !== undefined || typeof token !== "string" || token === "")
    return <DeadResetLink />;
  const requirements = await resetLinkRequirements(token);
  if (requirements === null) return <DeadResetLink />;
  return <ResetPasswordForm key={token} token={token} {...requirements} />;
}
