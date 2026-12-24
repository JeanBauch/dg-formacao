// The public interface of the auth module's domain.
export {
  holderPasswordMinLength,
  passwordMinLengthFor,
  passwordStrength,
  staffPasswordMinLength,
} from "./password-strength";
export type { PasswordStrength } from "./password-strength";
export { isEmailAddress } from "./email-address";
export type { HeaderSession } from "./header-session";
export {
  emailConfirmationDestination,
  forgotPasswordPagePath,
  inviteScreenPath,
  passwordResetPagePath,
} from "./pages";
export { can, isStaff } from "./permissions";
export type { Capability } from "./permissions";
export {
  defaultReturnPath,
  expiredSessionSignInPath,
  reauthSignInPath,
  returnPath,
  signInPath,
} from "./return-path";
export { rolesOf, staffRoles } from "./roles";
export type { StaffRole } from "./roles";
export { staffInvite } from "./staff-invite";
export type { StaffInvite } from "./staff-invite";
export {
  isSignInLocked,
  lockStartedBy,
  warnsOfTheLock,
} from "./sign-in-lockout";
export { isRecentSignIn, needsReauth } from "./staff-session";
export type { LockMinutes } from "./sign-in-lockout";
export {
  acceptanceRefusal,
  consentDocuments,
  signUpConsents,
  signUpDocuments,
  signUpNameMaxLength,
  signUpRefusal,
} from "./sign-up";
export type {
  AcceptanceRefusal,
  ConsentDocument,
  SignUpRefusal,
} from "./sign-up";
