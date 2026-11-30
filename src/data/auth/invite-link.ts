import "server-only";
import { auth } from "./auth";
import { asInviteSend } from "./emails";
import { loggable } from "./loggable";

// The app's page where the link of a password reset leads, the invite's
// included: the invite's link is a password reset's (A4.16).
const passwordPage = "/redefinir-senha";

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
        body: { email, redirectTo: passwordPage },
      }),
    );
  } catch (error) {
    (await auth.$context).logger.error(
      `Sending the staff invite's link failed: ${loggable(error)}`,
    );
  }
}
