// What the site's header shows of the session (C3.2): the visitor's "Entrar"
// and "Criar conta"; a signed-in person's "Minha conta" and "Sair"; and, for a
// staff account, "Backoffice" too. It names no one: the header of the R1 shows
// neither the name nor the e-mail of whoever is signed in.
export type HeaderSession = "visitor" | "signed-in" | "staff";
