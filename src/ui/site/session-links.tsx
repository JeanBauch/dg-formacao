import Link from "next/link";
import { Button } from "@/ui/primitives/button";
import { cn } from "@/ui/primitives/utils";
import { texts } from "./texts";

// Where the two links sit in the header: from 768 px, both; below it, the menu
// holds them, and the header none. With scripts off there is no menu (C3.12),
// so below 768 px the header keeps "Entrar", with a 44 px target, and "Criar
// conta" is the footer's.
const inTheHeader = {
  links: "hidden md:flex no-scripting:flex",
  signIn: "max-md:h-11",
  signUp: "max-md:hidden",
};

// "Entrar" and "Criar conta" (C3.2): the visitor's place in the header, and in
// its menu. A person with a session sees them as well until the next ticket
// reads the session (#144), which replaces this part.
export function SessionLinks({
  place,
  onNavigate,
}: {
  place: "header" | "menu";
  onNavigate?: () => void;
}) {
  const header = place === "header";
  return (
    <div className={cn("flex items-center gap-3", header && inTheHeader.links)}>
      <Button
        asChild
        variant="ghost"
        className={cn("h-10 px-4 text-label-md", header && inTheHeader.signIn)}
      >
        <Link href="/entrar" onClick={onNavigate}>
          {texts.session.signIn}
        </Link>
      </Button>
      <Button
        asChild
        className={cn("h-10 px-4 text-label-md", header && inTheHeader.signUp)}
      >
        <Link href="/cadastro" onClick={onNavigate}>
          {texts.session.signUp}
        </Link>
      </Button>
    </div>
  );
}
