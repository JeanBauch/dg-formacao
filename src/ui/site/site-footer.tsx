import Link from "next/link";
import { siteConfiguration } from "@/domain/config/site";
import { cn } from "@/ui/primitives/utils";
import { ContactLink } from "./contact-link";
import { focusRing } from "./focus";
import { texts } from "./texts";

// The five links of the footer (C3.5), in the order it shows them. Termos de
// Uso and Política de Privacidade join with the ticket that creates the two
// pages (C8.4).
const footerLinks = [
  { label: texts.navigation.home, href: "/" },
  { label: texts.navigation.catalog, href: "/cursos" },
  { label: texts.navigation.aboutUs, href: "/quem-somos" },
  { label: texts.navigation.ourFaith, href: "/nossa-fe" },
  { label: texts.session.signUp, href: "/cadastro" },
] as const;

// The site's one footer (C3.5), a Server Component, night whatever the page. It
// is on every page that has the header, but the two-panel screens, and it
// carries the navigation too, so a window under 768 px with no script still
// reaches every page (C3.12).
export function SiteFooter() {
  return (
    <footer className="dark border-t border-border bg-background text-foreground">
      <div className="mx-auto grid max-w-content gap-8 px-5 py-10 md:grid-cols-3 md:px-8 xl:px-12">
        <div className="flex flex-col gap-2">
          <p className="font-display text-headline-sm text-foreground">
            {texts.footer.owner}
          </p>
          <p className="text-body-md text-muted-foreground">
            {texts.footer.tagline}
          </p>
        </div>
        <nav aria-label={texts.footer.navigationLabel}>
          <ul className="flex flex-col gap-1">
            {footerLinks.map(({ label, href }) => (
              <li key={href}>
                <Link
                  href={href}
                  className={cn(
                    "inline-block rounded-lg py-1 text-body-md text-muted-foreground hover:text-foreground",
                    focusRing,
                  )}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-col items-start gap-3">
          <address className="text-body-md text-muted-foreground not-italic">
            {siteConfiguration.address}
          </address>
          <ContactLink value={siteConfiguration.contact} />
        </div>
      </div>
    </footer>
  );
}
