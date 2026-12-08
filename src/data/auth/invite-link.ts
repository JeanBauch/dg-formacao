import "server-only";
import { loggable, logger } from "@/infra/telemetry/logger";
import { passwordResetPagePath } from "@/domain/auth";
import { auth } from "./auth";
import { asInviteSend } from "./emails";

// The send of an invite, a step apart from its write and after its commit
// (A4.2): Better Auth itself makes the link that sets the password, a
// password reset's, and the invite's e-mail takes it to the invited person,
// with its 30 minutes and the way once they pass (A4.16).
//
// Nothing here throws: the invite is done by then, and the person still gets
// a link through "Esqueci minha senha" (A4.16), as after an e-mail that fails
// to leave (A3.9). Only the failure's name and code reach the log: the failed
// query's values hold the link's token (RNF-OBS-01).
export async function sendInviteLink(email: string) {
  try {
    await asInviteSend(() =>
      auth.api.requestPasswordReset({
        body: { email, redirectTo: passwordResetPagePath },
      }),
    );
  } catch (error) {
    logger.error("staff-invite-link-send-failed", { error: loggable(error) });
  }
}
