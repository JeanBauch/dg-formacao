import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/data/auth";
import {
  expiredSessionSignInPath,
  inviteScreenPath,
  reauthSignInPath,
} from "@/domain/auth";
import { InviteForm } from "@/ui/backoffice/invite-form";
import { texts } from "@/ui/backoffice/texts";

// The invite screen (/backoffice/equipe/convite), where an admin invites a
// person to the staff (Convite). As on the backoffice's home, everything that
// names the screen streams in once the staff gate has let the session in, so
// the static shell is the same for an account the gate refuses. The page asks
// for any staff session of the admin's; the invite itself asks for a sign-in
// of the last 10 minutes, and its answer sends an older one to sign in again,
// back to this screen (A4.4).
export default function InvitePage() {
  return (
    <Suspense fallback={<p className="min-h-64">{texts.home.loading}</p>}>
      <InviteScreen />
    </Suspense>
  );
}

// An instructor sees the backoffice, so the screen says that inviting is not
// theirs to do; an account with no staff role gets "not found" (section 4).
// The form is the allowed session's alone: any other answer of the gate gets
// "not found" (deny by default).
async function InviteScreen() {
  const answer = await requireStaff({
    route: inviteScreenPath,
    capability: "user:manage",
  });
  if (answer.status === "signed_out")
    redirect(expiredSessionSignInPath(inviteScreenPath));
  if (answer.status === "reauth") redirect(reauthSignInPath(inviteScreenPath));
  if (answer.status === "forbidden")
    return (
      <>
        <h1 className="text-2xl font-semibold">{texts.invite.title}</h1>
        <p>{texts.invite.forbidden}</p>
      </>
    );
  if (answer.status !== "allowed") notFound();
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.invite.title}</h1>
      <InviteForm />
    </>
  );
}
