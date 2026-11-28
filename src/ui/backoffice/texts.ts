// The texts of the backoffice, in pt-BR, kept apart from the markup (RNF-UX-01,
// 03 and 04). The loading text names nothing: an account with no staff role
// sees it too, before the page answers "not found" (A4.7).
export const texts = {
  home: {
    title: "Backoffice",
    loading: "Carregando…",
  },
} as const;
