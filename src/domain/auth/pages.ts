// The app's pages that more than one layer names: the backoffice's invite
// screen, and those that Better Auth's links in an e-mail lead to, which each
// request that sends one names as its destination.

// The backoffice's invite screen (Convite): the route the invite's action is
// gated by, and where its new sign-in returns (A4.4).
export const inviteScreenPath = "/backoffice/equipe/convite";

// "Esqueci minha senha": where a person asks for a password reset's link, which
// the security warning of a lock points to (B7.3).
export const forgotPasswordPagePath = "/esqueci-a-senha";

// "Redefinir senha": where a password reset's link takes its token, the
// invite's link included (A4.16).
export const passwordResetPagePath = "/redefinir-senha";

// Where a confirmation link takes its person: "Confirmar e-mail", marked as
// the way a link comes in, so the page opened by its address alone claims no
// confirmation. Better Auth adds `error` to it when it refuses the link.
export const emailConfirmationDestination = "/confirmar-email?confirmado=1";
