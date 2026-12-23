import { BookOpen, House, Library, type LucideIcon, Users } from "lucide-react";
import { texts } from "./texts";

export type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

// The four links of the header and of its menu (C3.1), in the order the header
// shows them. The catalog's address is the one the spec D will serve.
export const siteNavigation: readonly NavigationItem[] = [
  { label: texts.navigation.home, href: "/", icon: House },
  { label: texts.navigation.aboutUs, href: "/quem-somos", icon: Users },
  { label: texts.navigation.ourFaith, href: "/nossa-fe", icon: BookOpen },
  { label: texts.navigation.catalog, href: "/cursos", icon: Library },
];

// Whether the page at `pathname` is the one the link leads to, for
// `aria-current`: the start is only itself, the others are their page and what
// lies under it.
export function isCurrentPage(href: string, pathname: string | null) {
  if (pathname === null) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
