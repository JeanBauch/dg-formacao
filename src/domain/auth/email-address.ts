import "@/domain/zod-jitless";
import { z } from "zod";

// Whether Better Auth takes this as an e-mail address: the check its sign-in
// makes before anything else, with the same zod. A browser's own check takes
// more, such as an address missing its top-level domain, so a screen that must
// not go on with an address the sign-in will refuse checks it with this first.
export function isEmailAddress(email: string) {
  return z.email().safeParse(email).success;
}
