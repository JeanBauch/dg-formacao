import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/data/auth";
import { expiredSessionSignInPath, reauthSignInPath } from "@/domain/auth";
import { SignOutButton } from "@/ui/auth/sign-out-button";
import { texts } from "@/ui/backoffice/texts";

// The backoffice's home (/backoffice), the R0's minimal staff page. Everything
// that names the backoffice streams in once the staff gate has let the
// session in, so the static shell, the title included, is the same for an
// account the gate refuses. With Cache Components that shell starts the
// response, so the "not found" of an account with no staff role is the
// not-found page with `noindex`, under the status the shell already sent.
export default function BackofficePage() {
  return (
    <Suspense fallback={<p className="min-h-24">{texts.home.loading}</p>}>
      <BackofficeHome />
    </Suspense>
  );
}

// The home asks for no capability: every staff role sees it.
async function BackofficeHome() {
  const answer = await requireStaff({ route: "/backoffice" });
  // A cookie the edge let through can still be one of a session that is no
  // longer valid: the page goes to the sign-in (A4.7), which says the session
  // expired.
  if (answer.status === "signed_out")
    redirect(expiredSessionSignInPath("/backoffice"));
  if (answer.status === "reauth") redirect(reauthSignInPath("/backoffice"));
  if (answer.status !== "allowed") notFound();
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.home.title}</h1>
      <SignOutButton />
    </>
  );
}
