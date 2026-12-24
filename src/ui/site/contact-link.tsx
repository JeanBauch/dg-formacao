import { ExternalLink } from "lucide-react";
import { siteContactLink } from "@/domain/config/site-contact";
import { cn } from "@/ui/primitives/utils";
import { focusRing } from "./focus";
import { texts } from "./texts";

// "Fale Conosco" (C3.6): the site's one contact, read through its validation
// as the page renders, so a value that is neither an e-mail address nor an
// address with https: fails the build. An address on another site opens in the
// same tab and says that it leads there, in the link's name and with an icon.
export function ContactLink({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const { href, leavesTheSite } = siteContactLink(value);
  return (
    <a
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg text-foreground underline underline-offset-4",
        focusRing,
        className,
      )}
    >
      {texts.contact.label}
      {leavesTheSite && (
        <>
          {" "}
          <span className="sr-only">({texts.contact.leavesTheSite})</span>
          <ExternalLink className="size-3.5" />
        </>
      )}
    </a>
  );
}
