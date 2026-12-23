import { isEmailAddress } from "@/domain/auth/email-address";

// What a link of the site's configuration may be (C3.6, RNF-SEG-12): an e-mail
// address, or an address with `https:`. The footer reads the values through
// these functions as it renders, so a value that is neither fails the build
// that prerenders it, not a visitor's click.

export type SiteLink = {
  href: string;
  // A link to another site: the page says so, and it opens in the same tab.
  leavesTheSite: boolean;
};

// The address, as the URL parser reads it, when it has `https:`, a host and no
// credentials; null for anything else.
function httpsAddress(value: string) {
  // The parser reads `https:///x` as the host `x`: the text itself must put a
  // host right after the two slashes.
  if (!/^https:\/\/[^/\s]/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (url.hostname === "" || url.username !== "" || url.password !== "") {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function siteContactLink(value: string): SiteLink {
  if (isEmailAddress(value)) {
    return { href: `mailto:${value}`, leavesTheSite: false };
  }
  const href = httpsAddress(value);
  if (href === null) {
    throw new Error(
      "The site's contact must be an e-mail address or an address with https:.",
    );
  }
  return { href, leavesTheSite: true };
}

export function siteMapLink(value: string) {
  const href = httpsAddress(value);
  if (href === null) {
    throw new Error("The site's map link must be an address with https:.");
  }
  return href;
}
