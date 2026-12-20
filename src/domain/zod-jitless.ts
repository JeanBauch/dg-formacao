import { z } from "zod";

// Imported, for its effect, by each module that builds a schema the browser
// loads, before the schema: zod, on its first schema, tries `new Function` to
// see whether eval is allowed, and a page under the content security policy
// (no 'unsafe-eval', C5.1) reports that caught attempt as a violation. With
// `jitless` zod never tries, and its parsing only loses a speed-up that
// these small schemas do not need.
z.config({ jitless: true });
