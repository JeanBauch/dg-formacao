---
name: ui-design-system
description: Design system of this project, the DESIGN.md tokens in Tailwind 4 with shadcn/ui on Radix, lucide icons and next/font, held to WCAG 2.1 AA, first-party assets (RPV-15) and the CSP. Use when a change touches `src/ui/`, `globals.css`, Tailwind classes, a shadcn component, icons, fonts or a page's images.
---

Rules for this project's interface: one design system (RNF-UX-05), WCAG 2.1 AA (RNF-UX-01), and nothing loaded from third parties (RPV-15). Installed: `tailwindcss` 4.3 on the `@tailwindcss/turbopack` loader of `next.config.ts`, and `next` 16.5 for `next/font` and `next/image`. shadcn/ui on Radix, `lucide-react` and the theme arrive with the design system of R1 (requirements 9.1 and 10.4), so their rules are in Unverified. Versions checked in December 2026: shadcn CLI 4.24 (style `radix-nova`), `radix-ui` 1.8, `lucide-react` 1.91.

The values are in [TOKENS.md](TOKENS.md): the colors of each tone, the checked contrast pairs, type, shape, space and elevation. They come from `docs/DESIGN.md`, a verbatim copy of the prototype's design tokens. Where the two differ, TOKENS.md wins, and its Divergences section gives the reason for each. DESIGN.md stays a verbatim copy: a new or changed value goes to TOKENS.md, with its reason.

When you build or change a screen that exists in the prototype, read [PROTOTYPE.md](PROTOTYPE.md) first: it finds the section in the prototype's source and says which source wins when two differ.

## Accessibility (RNF-UX-01)

- **Contrast.** Text needs 4.5:1. Large text needs 3:1: 24px and up, or 18.66px at weight 700, which here means the `display-*`, `headline-xl` and `headline-lg` tokens. What identifies a control or its state needs 3:1 against every color it touches (1.4.11): an input's border, the focus indicator, an icon that carries meaning, a chart's bars. Every pair on screen is a row of TOKENS.md's Checked pairs. For a new pair, compute it (WCAG relative luminance, with a translucent color first composited over what lies under it) and add its row before the code uses it.
- **Fields.** Each field has its `<label>`, tied by an id from `useId`. Its error is its description (`aria-describedby`), and the field is `aria-invalid` while the error shows. A message about the whole form has `role="alert"`. The model is `src/ui/auth/fields.tsx`. Tests: `e2e/sign-up.spec.ts`, "a sign-up without … is refused with what to do, linked to its field (A2.3)"; `e2e/password-screens.spec.ts`, 'on "Esqueci minha senha", an e-mail the server refuses is said at the e-mail field (A3.11)'.
- **Focus.** The keyboard reaches every link, button and field in the order the screen shows them, each with a focus that can be seen. Test: `expectLabelsAndVisibleFocus` (`e2e/support/screen.ts`), which checks the labels too and reads the focused control's outline, called by the A3.11 tests such as '"Redefinir senha" has labels and a visible focus, and loads nothing from third parties (A3.11)'. That is why the primitives draw their focus as an outline (Unverified, Components).
- **Reflow.** At 320 CSS px of width, a page reads with no horizontal scroll (1.4.10). It is the one limit: RNF-UX-02's smallest supported width is the same 320px. No test yet (Unverified, Verify).
- **Text alternatives (1.1.1).** An image that informs has an `alt` that says what it shows; a decorative one has `alt=""`. A chart also gives its numbers in text. Text that is only decoration, such as the ranking's watermark numbers, is `aria-hidden`, and its meaning lives in the markup (an `<ol>`).

## Third parties and raw HTML

- **First-party (RPV-15).** Fonts, icons, images and scripts come from the app's origin or its media subdomain. The YouTube player loads only after the person clicks play. Test: `thirdPartyRequestsOf` (`e2e/support/screen.ts`), in the same A3.11 tests ("… loads nothing from third parties").
- **Markup by React (RNF-SEG-12).** `react/no-danger` refuses `dangerouslySetInnerHTML` (`eslint.base.mjs`). A generated file that uses it is rewritten without it, and the rule stays on. One exception is decided for R1 and is not in the code yet (#135, C9.8): the single JSON-LD component disables the rule on the line that uses it, and nowhere else, with its escaping tested. Test: `src/lint/boundaries.test.ts`, "raw HTML is forbidden (A6.6)" > "dangerouslySetInnerHTML is react/no-danger".

## Verify

Done when all of these hold for the change:

1. `pnpm lint` and `pnpm typecheck` exit 0.
2. Each screen the change adds or restyles has an e2e test that calls `expectLabelsAndVisibleFocus` and expects `thirdPartyRequestsOf` to be empty at its end, and `pnpm test:e2e` passes it (it serves the last build, made as CLAUDE.md says).
3. Each color pair the change puts on screen is a passing row of Checked pairs.

## Version traps

- **Configuration lives in CSS.** The theme is `@theme` in `src/app/globals.css`; there is no `tailwind.config.js`. A theme value that reads another variable goes in `@theme inline`, so the class reads the variable where it is used, which is what lets a `.dark` section change it. Without `inline`, the value is resolved once at `:root`, and every section shows the day.
- **The loader is `@tailwindcss/turbopack`,** declared in `next.config.ts`, with no PostCSS config. A guide that adds `postcss.config.mjs` with `@tailwindcss/postcss` describes the usual setup, not this one.
- **Dark is a variant the theme declares.** Until it declares `@custom-variant dark (&:where(.dark, .dark *));`, `dark:` follows the system's color scheme, as the `dark:text-red-400` of `src/ui/auth/fields.tsx` does today.
- **`outline-none` is `outline-style: none`,** and it also sets the `--tw-outline-style` variable that `outline-2` reads, so on the same element it cancels a focus outline. v3's transparent outline is now `outline-hidden`, which shows only in forced-colors mode.
- **The default palette is oklch.** `slate-500` is not the `#64748B` DESIGN.md quotes, a v3 value. Colors come from the theme's tokens.

## Unverified

No code or test backs these rules yet. They arrive with the design system of R1 (requirements 10.4), and each heading names that slice. Check each one against the code when it lands.

### Theme (R1)

- `src/app/globals.css` holds the whole theme, in this order: `@import "tailwindcss"`, the init's `@import "tw-animate-css"` and `@import "shadcn/tailwind.css"`, the dark variant, the `:root` and `.dark` variables of TOKENS.md, `@theme inline` mapping each `--color-*` to them and the fonts to next/font's variables, and `@theme static` for type, shadow and container. Tailwind emits only the variables some class uses, and `static` emits them all, so a test can read every value; the colors stay in `@theme inline` (#135, C1.1).
- What the init and create-next-app leave that TOKENS.md lacks goes away: the `--radius-*: calc(var(--radius) * n)` lines (the radius scale is Tailwind's default), the `--chart-*` and `--sidebar-*` variables until their component arrives, the Geist fonts and the `prefers-color-scheme` block.
- The base layer keeps `border-border`, and its `outline-ring/50` becomes `outline-ring` (D18).

### Tones (R1)

- **Day** is `:root`. **Night** is the `dark` class on a section's element: the header by default, the hero, the featured course, the footer, and every frame over a photo (a thumbnail, a card with the overlay). The tone is the section's alone: the operating system's theme plays no part, so there is no `prefers-color-scheme` rule and no theme provider such as `next-themes`.
- **Header tone** (#135, C3.13 to C3.18). On a page with a night hero, the header is night over the hero, turns day when the hero's end passes under it, and turns night again back at the top; a night section further down does not darken it. On any other page it stays night. Its background is opaque in both tones, with the pairs D1, D3 and D12 in day and N1 and N3 in night. The change has no transition under reduced motion. The mobile menu takes the header's tone; if it is a portal, the tone is set on it.
- **Semantic classes** color everything: `bg-background`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `border-border` and the rest of TOKENS.md's Colors. The same markup then works in either tone. The one literal color is the play button's glass (TOKENS.md, Elevation).
- **Portals** (dialog, popover, menu, select, toast) mount in `<body>`, so their content takes the day tone, even when the trigger sits in a night section.

### Components (R1)

- **Install** with `pnpm dlx shadcn@latest init -b radix`. `components.json` then has the style `radix-nova`; set `tailwind.css` to `src/app/globals.css`, leave `tailwind.config` empty, keep `iconLibrary` at `lucide`, point the aliases `components`, `ui`, `lib` and `hooks` to `@/ui/primitives`, and `utils` to `@/ui/primitives/utils`.
- **Primitives** are the generated files, in `src/ui/primitives/`: the project's own code from the moment they land, reviewed like any other. A feature composes them in `src/ui/<feature>/`.
- **Review each file `shadcn add` writes** before its first use. Done when a search of `src/ui/primitives/` for `ring-ring/50`, `bg-primary/80`, `focus:bg-accent`, `focus:bg-destructive/10` and `data-selected:bg-muted` finds nothing.
  - **Focus of a control** (button, field, checkbox, switch, trigger, tab): `outline-none` and the `focus-visible:ring-3 focus-visible:ring-ring/50` pair (or `ring-[3px]`) become `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-background`. That draws an opaque red line 2px out, with a band of the tone's background between it and the control, since the line touching a red button would be 1:1 with it (F1 to F7). The line is an outline, which `expectLabelsAndVisibleFocus` reads and forced-colors mode keeps; the band is a ring, which that mode drops. A focusable element outside the primitives, such as a card that is a link, takes the same classes.
  - **Highlighted item** of a menu, select or command: each class that colors the highlight (`focus:bg-accent`, `data-selected:bg-muted`, the destructive variant's `focus:bg-destructive/10`), with its text and icon classes, becomes `bg-primary` with `text-primary-foreground` (F8 to F13).
  - **Hover fills** behind text: `hover:bg-primary/80` becomes `hover:bg-primary-hover` (D9, against D10), and the secondary variant's `color-mix` hover becomes `hover:bg-secondary-hover`.
  - **`dark:` classes** now apply inside night sections: each color pair they make is checked like any other.
  - **chart:** `ChartStyle` writes a `<style>` element through `dangerouslySetInnerHTML`. Delete it, and set each series' color as a CSS variable on the container's `style` prop, from a theme token (`var(--primary)`), so that it follows the tone.
  - **sonner:** delete its `next-themes` import and set `theme="light"`.
  - **combobox:** the Radix base's file imports `@base-ui/react`. Build the combobox from `command` and `popover`, as shadcn's Radix docs do.
  - **sidebar:** it keeps its open state in a cookie, which is not essential (RPV-14). Keep the state in React.
- **Radix's inline styles** (position, its `--radix-*` variables) pass the CSP's `'unsafe-inline'` (CSP, below), so the `nonce` props of ScrollArea and Select stay unset.

### Icons (R1)

- `lucide-react` sets `aria-hidden` on its icons by default, so an icon is decorative. An icon-only control carries its own name (`aria-label` on the button), and its icon stays hidden.
- An icon that carries meaning keeps 3:1 against its ground.
- lucide 1.x has no brand icons. The Instagram, YouTube and WhatsApp marks are the app's own SVG components.

### Fonts (R1)

- `next/font/google` in `src/app/layout.tsx` loads `Epilogue` and `Plus_Jakarta_Sans`. Both are variable fonts, so they take no `weight`; each has `subsets: ["latin"]` and a `variable` (`--font-epilogue`, `--font-plus-jakarta-sans`) set on `<html>`. `@theme inline` maps `--font-display` to the first and `--font-sans` to the second. They replace Geist.
- next/font fetches the files at build time and serves them from the app, so the browser never calls Google (RPV-15, `font-src 'self'`).
- `font-display` sets the display and headline tokens down to `headline-md`; everything else is `font-sans`, the body's default (TOKENS.md, Type).

### CSP (R1)

The policy is ADR-010 (`docs/adr/0010-csp-sem-nonce.md`), with no nonce: a nonce would render every page on request and drop the partial prerendering. For the interface:

- `style-src 'self' 'unsafe-inline'` lets Radix's inline styles and next/font's styles through.
- `img-src` has no `data:`, so `next/image` goes without `placeholder="blur"`: in production it writes the blurred image as a `data:` URL in an inline style, which the CSP blocks. The image's frame shows `bg-muted` while it loads. In this project, this rule prevails over the `blurDataURL` tip of skill `seo`.
- R1's policy holds no third-party origin but Sentry's in `connect-src`: `img-src 'self'`, `frame-src 'none'`. YouTube and R2's signed URLs arrive with R2, the media subdomain with R4 (ADR-010, note of R1).
- An image comes from the app and, from R4, from the media subdomain. A background or an icon written as a `data:` URL is blocked the same way, so it becomes a file of the app.

### Verify (R1)

- **axe:** requirements 9.1 name Playwright with axe. R1 installs `@axe-core/playwright` (4.14 on npm, December 2026; not in `package.json` yet) with one helper (#135). Each public page gets an axe run with the tags `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa`, with no violation. axe cannot measure text over a photo or a gradient, so those pairs come from Checked pairs.
- **Three engines** (#135, C1.7): CI will install Chromium, Firefox and WebKit, and run on all three the tests marked for them: the header's, the reflow's and the doctrines', and the carousel's with spec #136. The rest stays on Chromium only.
- **Reflow:** each screen, at a viewport 320px wide, has no horizontal scroll: the `scrollWidth` of `<html>` equals its `clientWidth`. One helper, which each screen's test calls (#135, C1.6).
- **Focus:** `expectLabelsAndVisibleFocus` passes on the primitives as it is, because their focus is an outline (Components).

### Version traps (R1)

- shadcn's `init` has defaulted to Base UI since July 2026; `-b radix` keeps Radix. Examples with a `render` prop or `@base-ui/react` belong to the other base; Radix composes with `asChild`.
- Components import the unified `radix-ui` package. Guides with one `@radix-ui/react-*` package per primitive are older.
- `tw-animate-css` replaces v3's `tailwindcss-animate` plugin.
- lucide 1.x deprecated `absoluteStrokeWidth`; `nonScalingStroke` replaces it.
