import { dirname } from "node:path";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

// ADR-009, item 2: provider SDKs live only in the infrastructure layer, the
// error reporting's (`@sentry/*`) among them, which the instrumentation, the
// error pages and the browser's start reach through it too (#71). These are
// anchored regexes: a bare `group` name uses gitignore semantics and would
// also match a local file or folder called `resend`.
const providerPackages = {
  regex: "^(@vercel/|@supabase/|@aws-sdk/|@mux/|@sentry/|resend(/|$))",
  message:
    "Provider SDKs are allowed only in src/infra/**; call the infra interface instead (ADR-009).",
};

// ADR-009, item 2: the domain layer is pure and knows no framework.
const nextImports = {
  regex: "^next(/|$)",
  message: "src/domain/** is pure: it must not import Next.js (ADR-009).",
};

// Section 9.12.1: the seven modules cut across the domain, data and actions layers.
const modules = [
  "auth",
  "catalog",
  "learning",
  "editorial",
  "home",
  "analytics",
  "audit",
];
const moduleLayers = ["domain", "data", "actions"];

// A module reaches another one only through its public interface, the module
// folder itself (its index.ts). The shared src/data/db and src/data/tags.ts are
// not modules, so they are never matched, and neither are folders that merely
// share a module's name outside the module layers (src/ui/catalog). The index
// is the public interface and passes. Both the alias and the relative form are
// caught.
function internalImportPattern(other) {
  const layers = moduleLayers.join("|");
  return {
    regex: `^(@/(${layers})/|(\\.\\./)+((${layers})/)?)${other}/(?!index(\\.[a-z]+)?$).+`,
    message: `Import "${other}" through its public interface (the module index), not an internal file (section 9.12.1).`,
  };
}

// The specifier of a module's folder in the data layer, by the alias or a
// relative path, as in `@/data/auth`, `../auth` or `../../data/auth`. As in
// the module rule, a relative path counts only when it leaves the importer's
// folder: `./auth` is a file next to it, such as the schema's own auth tables.
// Two folders are the exception, given here as `sameFolderPrefix`: from the
// root of src a module's folder is `./data/auth`, and from the data layer's own
// folder it is `./auth`.
function dataModuleSpecifier(module, sameFolderPrefix) {
  const prefixes = [
    "@/data/",
    "(\\.\\./)+(data/)?",
    ...(sameFolderPrefix === undefined ? [] : [sameFolderPrefix]),
  ];
  return `(${prefixes.join("|")})${module}`;
}
const fromSrcRoot = "\\./data/";
const fromDataFolder = "\\./";

// B4.11: the three cleanups of spec A, which delete data, are exposed by no
// route but the daily job's, which authenticates its caller. Only the jobs
// layer imports them, by name from their module's interface, or their own
// files; their module's data layer and the tests do too. Caught: a named
// import, with or without `as`, `import * as`, `export { … } from`, `export *`
// and `export * as`. Not caught: a dynamic `import()`, which the rule does not
// see, and TypeScript's `import x = require()`, which the project does not use.
// B4.12: the writer of the record of runs and the measure of the database's
// size it keeps are in the list too, as only the daily job calls them.
const cleanups = [
  {
    module: "auth",
    names: ["deleteUsersWithoutHolderProfile", "deleteExpiredRateLimitRows"],
    files: ["users-without-holder-profile", "rate-limit-cleanup"],
  },
  {
    module: "audit",
    names: ["purgeSecurityEvents", "recordJobRun", "measureDatabaseSize"],
    files: ["security-events-purge", "job-runs"],
  },
];
const cleanupMessage =
  "The daily job's cleanups and its other data functions, such as the record of runs, are imported only by the jobs layer (src/jobs), so no other route exposes them (B4.11, B4.12).";

function cleanupPatterns({ module, names, files }, sameFolderPrefix) {
  const specifier = dataModuleSpecifier(module, sameFolderPrefix);
  return [
    {
      regex: `^${specifier}(/index(\\.[a-z]+)?)?$`,
      importNames: names,
      message: cleanupMessage,
    },
    {
      regex: `^${specifier}/(${files.join("|")})(\\.[a-z]+)?$`,
      message: cleanupMessage,
    },
  ];
}

// Every cleanup, which a file outside the jobs layer and the cleanups' own
// modules may not import, by the paths that leave its folder...
function allCleanupPatterns(sameFolderPrefix) {
  return cleanups.flatMap((cleanup) =>
    cleanupPatterns(cleanup, sameFolderPrefix),
  );
}

// ...and, for a file in a module's data layer, the other modules' cleanups.
function otherModulesCleanupPatterns(ownDataModule) {
  return cleanups
    .filter(({ module }) => module !== ownDataModule)
    .flatMap((cleanup) => cleanupPatterns(cleanup));
}

// B4.11: the jobs layer, which runs the cleanups, is imported only by the
// daily job's route, which authenticates the caller first.
const jobsLayer = "src/jobs/**";
const jobRoute = "src/app/api/jobs/daily/route.ts";
const jobsImports = {
  regex: "^(@/|(\\.\\.?/)+)jobs(/|$)",
  message:
    "The jobs layer (src/jobs) is imported only by the daily job's route, which authenticates the caller (B4.11).",
};
// What the jobs layer and the job's route follow: no provider package, and
// every module through its interface.
const jobsPatterns = [providerPackages, ...modules.map(internalImportPattern)];

const testFiles = [
  "src/**/*.test.{ts,tsx,mts,js,jsx,mjs}",
  "src/test/**",
  "e2e/**",
];

// A5.6: only the audit module writes the security log (registro de segurança),
// the only place with the client's IP (RNF-SEG-15). One file of the audit module
// writes it, and that file also reads it, for the daily cap only (A5.14);
// nothing else reads it but the purge. The schema defines it, tests read it,
// and the purge deletes its old rows in a file of its own,
// src/data/audit/security-events-purge.ts (A5.7).
const securityEventsWriter = "src/data/audit/security-events.ts";
const securityEventsPurge = "src/data/audit/security-events-purge.ts";
const securityEventsMessage =
  "Only the audit module writes the security log, and nothing reads it but its writer, for the daily cap (A5.14), and the purge: record events through the audit module's public interface (A5.6).";
const securityEventsReads = [
  // The table object, imported or re-exported...
  "ImportSpecifier[imported.name='securityEvents']",
  "ExportSpecifier[local.name='securityEvents']",
  // ...or taken by its name from the schema or the relational queries, as a
  // member or by destructuring...
  "MemberExpression[property.name='securityEvents']",
  "ObjectPattern > Property[key.name='securityEvents']",
  // ...or by the same name as a computed key, in a string or a template.
  "Literal[value='securityEvents']",
  "TemplateElement[value.raw='securityEvents']",
  // The table's name in raw SQL, as a template or as a string.
  "TemplateElement[value.raw=/security_events/]",
  "Literal[value=/security_events/]",
].map((selector) => ({ selector, message: securityEventsMessage }));

// `no-restricted-imports` replaces its options in each matching config block, so
// every block lists the complete set that applies to its files.
function restrictImports(...patterns) {
  return { "no-restricted-imports": ["error", { patterns }] };
}

// The blocks of one scope of files: its code follows every pattern, cleanups'
// included, and its tests every pattern but the cleanups'. The tests' block
// comes right after the code's, so a later, narrower scope overrides both.
function restrictedImportsOf({
  files,
  ignores = [],
  patterns,
  cleanupsBanned,
}) {
  return [
    {
      files,
      ignores: [...ignores, ...testFiles],
      rules: restrictImports(...patterns, ...cleanupsBanned),
    },
    {
      files: files.flatMap((pattern) =>
        testFiles.map((test) => [pattern, test]),
      ),
      ignores,
      rules: restrictImports(...patterns),
    },
  ];
}

// eslint-config-next registers the TypeScript resolver by its file's path, not
// by the name `typescript`, and the import plugin tries the resolvers in turn:
// options under a key of our own would come after Next's, which resolves `@/`
// by the root tsconfig. They go under Next's key, read from its configuration,
// as resolving the package from here may give another path.
function nextTypescriptResolverKey() {
  const key = nextVitals
    .flatMap((config) =>
      Object.keys(config.settings?.["import/resolver"] ?? {}),
    )
    .find((name) => /[\\/]eslint-import-resolver-typescript[\\/]/.test(name));
  if (key === undefined) {
    throw new Error(
      "eslint-config-next no longer registers eslint-import-resolver-typescript: point the `tsconfig` option at the resolver it uses now.",
    );
  }
  return key;
}

// The rules every file in the repository follows. The root config adds the
// ignores; the lint example test points `tsconfig` at its own type configuration.
//
// That test lints some examples more than once in one process, which is not a
// single run. Under CI=true typescript-eslint would infer a single CLI run and
// take a second parse of the same file for an autofix pass, typing it alone,
// with no imports and no lib, so imported names and even `Promise` would
// become error types.
export function baseConfig({ tsconfig } = {}) {
  return [
    ...nextVitals,
    ...nextTs,
    // Formatting belongs to Prettier; turn off ESLint rules that would fight it.
    prettier,
    // RNF-SEG-12: raw HTML injection is forbidden.
    { rules: { "react/no-danger": "error" } },
    {
      files: ["**/*.{ts,tsx,mts}"],
      languageOptions: {
        parserOptions: tsconfig
          ? {
              project: tsconfig,
              tsconfigRootDir: dirname(tsconfig),
              disallowAutomaticSingleRunInference: true,
            }
          : { projectService: true },
      },
      // Section 9.6: an `any` (the result of `request.json()`, for one) cannot
      // reach a use case or a typed variable before the schema validates it.
      rules: {
        "@typescript-eslint/no-unsafe-argument": "error",
        "@typescript-eslint/no-unsafe-assignment": "error",
      },
    },
    // The alias `@/*` resolves through the tsconfig that owns the files, in the
    // JavaScript ones too, as Next registers the resolver for them.
    {
      ...(tsconfig && {
        settings: {
          "import/resolver": {
            [nextTypescriptResolverKey()]: { project: tsconfig },
          },
        },
      }),
    },
    // Section 9.12.1: imports between modules do not form a cycle.
    // Before looking for one, the rule maps the strongly connected components of
    // the whole import graph, dependencies included, and its own
    // `ignoreExternal` does not reach that step: most of the lint's time went
    // into node_modules. No cycle through a package comes back to this code.
    {
      settings: { "import/ignore": ["node_modules"] },
      rules: { "import/no-cycle": "error" },
    },
    {
      files: ["src/**/*.{ts,tsx,mts,js,jsx,mjs}"],
      ignores: [
        securityEventsWriter,
        securityEventsPurge,
        "src/data/db/schema/**",
        "src/**/*.test.{ts,tsx,mts,js,jsx,mjs}",
        "src/test/**",
      ],
      rules: { "no-restricted-syntax": ["error", ...securityEventsReads] },
    },
    ...restrictedImportsOf({
      files: ["**/*.{ts,tsx,mts,js,jsx,mjs}"],
      ignores: ["src/infra/**"],
      patterns: [providerPackages, jobsImports],
      cleanupsBanned: allCleanupPatterns(),
    }),
    // The files at the root of src and directly in the data layer's folder
    // reach a module's folder by a path that stays in their own folder.
    ...restrictedImportsOf({
      files: ["src/*.{ts,tsx,mts,js,jsx,mjs}"],
      patterns: [providerPackages, jobsImports],
      cleanupsBanned: allCleanupPatterns(fromSrcRoot),
    }),
    ...restrictedImportsOf({
      files: ["src/data/*.{ts,tsx,mts,js,jsx,mjs}"],
      patterns: [providerPackages, jobsImports],
      cleanupsBanned: allCleanupPatterns(fromDataFolder),
    }),
    // The infrastructure layer imports the providers' packages, and still
    // neither the cleanups nor the jobs layer.
    ...restrictedImportsOf({
      files: ["src/infra/**"],
      patterns: [jobsImports],
      cleanupsBanned: allCleanupPatterns(),
    }),
    ...restrictedImportsOf({
      files: ["src/domain/**"],
      patterns: [providerPackages, nextImports, jobsImports],
      cleanupsBanned: allCleanupPatterns(),
    }),
    ...moduleLayers.flatMap((layer) =>
      modules.flatMap((module) =>
        restrictedImportsOf({
          files: [`src/${layer}/${module}/**`],
          patterns: [
            providerPackages,
            ...(layer === "domain" ? [nextImports] : []),
            ...modules
              .filter((other) => other !== module)
              .map(internalImportPattern),
            jobsImports,
          ],
          // A module's own cleanups are its data layer's files.
          cleanupsBanned:
            layer === "data"
              ? otherModulesCleanupPatterns(module)
              : allCleanupPatterns(),
        }),
      ),
    ),
    // The jobs layer reaches every module through its interface, the
    // cleanups included; the job's route reaches the jobs layer.
    ...restrictedImportsOf({
      files: [jobsLayer],
      patterns: jobsPatterns,
      cleanupsBanned: [],
    }),
    ...restrictedImportsOf({
      files: [jobRoute],
      patterns: jobsPatterns,
      cleanupsBanned: allCleanupPatterns(),
    }),
  ];
}
