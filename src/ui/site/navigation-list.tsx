import Link from "next/link";
import { cn } from "@/ui/primitives/utils";
import { focusRing } from "./focus";
import { isCurrentPage, siteNavigation } from "./navigation";

// The four links, with their icon. It holds no state: whoever renders it
// gives it the page's path, or null while the path is not known, which marks
// no page as the current one. The server draws it that way as the fallback of
// the client's list, so the links are in the HTML before any script, and the
// browser only adds `aria-current`.
export function NavigationList({
  pathname,
  orientation,
  onNavigate,
}: {
  pathname: string | null;
  orientation: "row" | "column";
  // The menu closes when a link is followed.
  onNavigate?: () => void;
}) {
  return (
    <ul
      className={cn(
        "flex gap-1",
        orientation === "column" ? "flex-col" : "items-center",
      )}
    >
      {siteNavigation.map(({ label, href, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            aria-current={isCurrentPage(href, pathname) ? "page" : undefined}
            onClick={onNavigate}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-label-md text-muted-foreground hover:text-foreground aria-[current=page]:font-bold aria-[current=page]:text-foreground aria-[current=page]:underline aria-[current=page]:decoration-primary aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8",
              orientation === "column" && "w-full py-3 text-body-xl",
              focusRing,
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span>{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
