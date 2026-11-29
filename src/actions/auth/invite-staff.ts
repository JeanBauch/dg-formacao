"use server";

import { recordStaffInvite, requireStaff, sendInviteLink } from "@/data/auth";
import { staffInvite } from "@/domain/auth";

// The invite (Convite, RF-AUT-08), the Server Action the backoffice's invite
// screen calls (#24): an admin invites a person to the staff with their name,
// their e-mail and their roles. Behind the staff gate with the capability of
// managing users; #24 adds the recent sign-in of 10 minutes to it. The write
// commits first, and only then does the link leave (A4.2). It answers with the
// result, a refusal included, and throws only for a failure nobody expects.
export async function inviteStaff(request: {
  name: string;
  email: string;
  roles: string[];
}) {
  const gate = await requireStaff({
    route: "/backoffice/equipe/convite",
    capability: "user:manage",
  });
  if (gate.status !== "allowed") return { status: gate.status };
  const invite = staffInvite(request);
  if (invite === null) return { status: "invalid" } as const;
  const written = await recordStaffInvite(invite, gate.userId);
  if (written.status === "email_taken") return written;
  await sendInviteLink(invite.email);
  return { status: "invited" } as const;
}
