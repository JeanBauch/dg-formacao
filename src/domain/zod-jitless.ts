import { z } from "zod";

// Imported, for its effect, by each module that builds a schema the browser
// loads, before the schema: zod, on its first schema, tries `new Function` to
// see whether eval is allowed, and a page under the content security policy
// (no 'unsafe-eval', C5.1) reports that caught attempt as a violation. With
// `jitless` zod never tries.
//
// The flag is global to the process. On the server, once one of those modules
// is loaded, every schema built after it (the configuration's, the data
// layer's) is jitless too; the cost there is only the loss of zod's
// speed-up, which these small schemas do not need. A new module with a schema
// the browser loads must import this file too, before the schema.
z.config({ jitless: true });
