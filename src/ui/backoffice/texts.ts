// The texts of the backoffice, in pt-BR, kept apart from the markup (RNF-UX-01,
// 03 and 04). The loading text names nothing: an account with no staff role
// sees it too, before the page answers "not found" (A4.7).
export const texts = {
  home: {
    title: "Backoffice",
    loading: "Carregando…",
  },
  // The invite (Convite) of a person to the staff, with the staff roles as the
  // glossary names them (Papel).
  invite: {
    title: "Convidar para a equipe",
    name: "Nome completo",
    email: "E-mail",
    roles: "Papéis",
    instructor: "Instrutor",
    admin: "Admin",
    submit: "Enviar convite",
    submitting: "Enviando o convite…",
    sent: "Convite enviado. A pessoa recebe um e-mail com o link para definir a senha.",
    // The way for an invite whose link expired is "Esqueci minha senha"
    // (A4.16).
    emailTaken:
      'Já existe uma conta com este e-mail. Se for de um convite que venceu, a pessoa define a senha em "Esqueci minha senha".',
    invalid:
      "Confira os dados: informe o nome, um e-mail válido e ao menos um papel.",
    // A staff account without the capability, to which the backoffice is
    // visible.
    forbidden: "Você não tem permissão para convidar pessoas para a equipe.",
    // A call that never got its answer: the network, or a failure of the
    // server's.
    failed:
      "Não foi possível enviar o convite agora. Tente de novo em alguns instantes.",
  },
} as const;
