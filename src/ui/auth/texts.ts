import {
  holderPasswordMinLength,
  type PasswordStrength,
  signUpNameMaxLength,
  staffPasswordMinLength,
} from "@/domain/auth";
import type { AuthError } from "./auth-client";

// A failure on the server's side, which the person cannot fix but by trying
// again later.
const serverFailure =
  "Algo deu errado do nosso lado. Tente de novo em alguns instantes.";

// A request that never reached the server, as when the network drops.
const connectionFailure =
  "Não foi possível concluir agora. Confira a sua conexão e tente de novo.";

// The two checkboxes of the acceptance (A2.1), the same on the sign-up and on
// the definition of a password by a reset's link (A4.15).
const adultDeclaration = "Declaro que tenho 18 anos ou mais.";
const acceptance =
  "Li e aceito os Termos de Uso e a Política de Privacidade (versão provisória).";

// The texts of the sign-up, the sign-in, the user's page and the screens of a
// forgotten password and of the e-mail's confirmation, in pt-BR, kept apart
// from the markup (RNF-UX-01, 03 and 04).
export const texts = {
  signIn: {
    title: "Entrar",
    email: "E-mail",
    password: "Senha",
    rememberMe: "Lembrar de mim",
    submit: "Entrar",
    submitting: "Entrando…",
    forgotPasswordLink: "Esqueci minha senha",
    sessionExpired: "A sua sessão expirou. Entre de novo para continuar.",
    // The staff's new sign-in (`reauth`), whose session may still be valid, as
    // one too old for an invite (A4.4) but not for the backoffice.
    signInAgain: "Por segurança, entre de novo para continuar.",
    signUpPrompt: "Ainda não tem conta?",
    signUpLink: "Criar conta",
  },
  forgotPassword: {
    title: "Esqueci minha senha",
    instructions:
      "Informe o e-mail da sua conta para receber um link e definir uma senha nova.",
    email: "E-mail",
    submit: "Enviar link",
    submitting: "Enviando…",
    // The same for an e-mail with or without an account (A3.5).
    sent: "Se houver uma conta com este e-mail, enviamos um link para definir uma senha nova. O link vale por 30 minutos.",
    signInLink: "Voltar para Entrar",
  },
  resetPassword: {
    title: "Redefinir senha",
    loading: "Carregando o formulário…",
    email: "E-mail da conta",
    password: "Senha nova",
    // The shortest password the link's account may set: a staff account's 12
    // characters or a holder's 8 (A4.19).
    passwordMinimum: (length: number) =>
      `A senha nova precisa ter pelo menos ${length} caracteres.`,
    adultDeclaration,
    acceptance,
    submit: "Salvar a senha e entrar",
    submitting: "Salvando…",
    deadLink:
      "Este link venceu ou já foi usado. Peça um link novo para definir a senha.",
    forgotPasswordLink: "Esqueci minha senha",
    // Followed by why the sign-in was refused.
    signInRefused:
      "A sua senha nova já vale, mas não foi possível entrar agora.",
    signInLink: "Entrar",
  },
  confirmEmail: {
    title: "Confirmar e-mail",
    loading: "Carregando…",
    confirmed: "O seu e-mail está confirmado.",
    userPageLink: "Ir para a sua conta",
    deadLink:
      "Este link de confirmação venceu ou já foi usado. Se o seu e-mail já está confirmado, não precisa fazer mais nada. Se não, peça outro link.",
    prompt: "Peça um link para confirmar o seu e-mail.",
    email: "E-mail",
    submit: "Enviar outro link de confirmação",
    submitting: "Enviando…",
    // True for every e-mail, as Better Auth answers every one alike without a
    // session.
    sent: "Se este e-mail tiver uma conta à espera de confirmação, enviamos um novo link. Confira a sua caixa de entrada.",
  },
  signUp: {
    title: "Criar conta",
    name: "Nome completo",
    email: "E-mail",
    password: "Senha",
    adultDeclaration,
    acceptance,
    submit: "Criar conta",
    submitting: "Criando a conta…",
    loading: "Carregando o formulário…",
    // Only what A2.20 says: nothing collects an e-mail to tell anyone when it
    // opens.
    closed: "O cadastro ainda não está aberto.",
    signInPrompt: "Já tem conta?",
    signInLink: "Entrar",
  },
  password: {
    show: "Mostrar senha",
    strength: {
      tooShort: `Força da senha: muito curta. Use pelo menos ${holderPasswordMinLength} caracteres.`,
      weak: "Força da senha: fraca. Misture letras maiúsculas e minúsculas, números e símbolos.",
      medium:
        "Força da senha: média. Uma senha mais longa ou com símbolos fica mais forte.",
      strong: "Força da senha: forte.",
    } satisfies Record<PasswordStrength, string>,
  },
  user: {
    title: "Sua conta",
    loading: "Carregando a sua conta…",
    name: "Nome",
    email: "E-mail",
    verification: "Situação do e-mail",
    verified: "Confirmado",
    notVerified: "Ainda não confirmado",
    resend: "Enviar outro link de confirmação",
    resending: "Enviando…",
    resent:
      "Enviamos um novo link de confirmação. Confira a sua caixa de entrada.",
    signOut: "Sair",
    signingOut: "Saindo…",
  },
  // A page that failed to render, as when the database drops a connection.
  pageError: {
    title: "Não foi possível abrir esta página",
    message: serverFailure,
    retry: "Tentar de novo",
  },
} as const;

const invalidEmail = "Informe um e-mail válido, como nome@exemplo.com.";

// What each refusal the screens can meet says, by the code the server answers
// with. Better Auth's own codes come with an English text, which the screens
// never show (ASSUMPTION 8 of #11).
const refusals: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD:
    "E-mail ou senha incorretos. Confira os dois e tente de novo.",
  INVALID_EMAIL: invalidEmail,
  // A body Better Auth's router refuses before its route runs. On the forms
  // that only ask for an e-mail, that is the e-mail's.
  VALIDATION_ERROR: invalidEmail,
  PASSWORD_TOO_SHORT: `Use uma senha de pelo menos ${holderPasswordMinLength} caracteres.`,
  PASSWORD_TOO_LONG: "Use uma senha de até 128 caracteres.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "Já existe uma conta com este e-mail. Entre com ele ou use outro e-mail.",
  NAME_REQUIRED: "Informe o seu nome para criar a conta.",
  NAME_TOO_LONG: `Use um nome de até ${signUpNameMaxLength} caracteres.`,
  ADULT_DECLARATION_REQUIRED:
    "Confirme que você tem 18 anos ou mais para criar a conta.",
  ACCEPTANCE_REQUIRED:
    "Aceite os Termos de Uso e a Política de Privacidade para criar a conta.",
  EMAIL_ALREADY_VERIFIED: "O seu e-mail já está confirmado.",
  // A request for another confirmation link, with a session of another e-mail.
  EMAIL_MISMATCH:
    "Este não é o e-mail da conta em que você entrou. Confira o e-mail digitado.",
  // A sign-in to a locked account (A2.16), and one of a staff user whose
  // right password is too short (A4.11). The sign-in page links to "Esqueci
  // minha senha", where either one resets or sets the password.
  ACCOUNT_LOCKED:
    "Muitas tentativas; tente de novo em alguns minutos ou redefina a senha.",
  STAFF_PASSWORD_TOO_SHORT: `Defina uma senha nova, com pelo menos ${staffPasswordMinLength} caracteres, em "Esqueci minha senha".`,
  // A password shorter than a staff account's, set by a reset's link (A4.19).
  PASSWORD_TOO_SHORT_FOR_STAFF: `Use uma senha de pelo menos ${staffPasswordMinLength} caracteres.`,
};

// The acceptance's refusals when the definition of a password by a reset's
// link answers them, not the sign-up (A4.15): the same codes, for another
// step.
const passwordDefinitionRefusals: Record<string, string> = {
  ADULT_DECLARATION_REQUIRED:
    "Confirme que você tem 18 anos ou mais para definir a senha.",
  ACCEPTANCE_REQUIRED:
    "Aceite os Termos de Uso e a Política de Privacidade para definir a senha.",
};

const tooManyRequests =
  "Muitas tentativas seguidas. Espere um minuto e tente de novo.";

// The message a screen shows for a failed call of the auth client. A request
// with no answer is the connection's failure; any other answer the screens do
// not know, a 500 with SIGN_UP_FAILED among them, is the server's.
export function errorMessage({ code, status }: AuthError) {
  if (code !== undefined && code in refusals) return refusals[code];
  if (status === 429) return tooManyRequests;
  if (status === 0) return connectionFailure;
  return serverFailure;
}

// The message "Redefinir senha" shows for a failed call: that of the screens,
// but for the acceptance's refusals, which are the definition's.
export function passwordDefinitionErrorMessage(error: AuthError) {
  const { code } = error;
  if (code !== undefined && code in passwordDefinitionRefusals)
    return passwordDefinitionRefusals[code];
  return errorMessage(error);
}
