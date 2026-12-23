import Link from "next/link";
import { Button } from "@/ui/primitives/button";
import { cn } from "@/ui/primitives/utils";
import { texts } from "./texts";

// "Entrar" and "Criar conta" (C3.2): the visitor's place in the header, and in
// its menu. A person with a session sees them as well until the next ticket
// reads the session (#144), which replaces this part.
export function SessionLinks({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?: () => void;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Button asChild variant="ghost" className="h-10 px-4 text-label-md">
        <Link href="/entrar" onClick={onNavigate}>
          {texts.session.signIn}
        </Link>
      </Button>
      <Button asChild className="h-10 px-4 text-label-md">
        <Link href="/cadastro" onClick={onNavigate}>
          {texts.session.signUp}
        </Link>
      </Button>
    </div>
  );
}
