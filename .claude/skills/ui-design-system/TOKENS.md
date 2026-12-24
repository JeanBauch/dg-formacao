# Tokens (Unverified, R1)

The theme's values, for `src/app/globals.css` when the design system of R1 lands: no code has them yet. They come from `docs/DESIGN.md`, the prototype's verbatim copy, and win over it where the two differ; each divergence says why. The rules that use them are in [SKILL.md](SKILL.md).

## Divergences from DESIGN.md

1. **The palette is the prose's, not the front matter's.** DESIGN.md holds two: a Material 3 dark scheme in its front matter and the palette of its Colors section. The prototype's pages color with the second, in about 95% of their color classes; the front matter's tokens appear mostly on one page, and 28 of them on none. Decided in December 2026, before R1's spec.
2. **Muted text sits on #F8FAFC; what sits on #F1F5F9 takes the foreground.** DESIGN.md sets #64748B metadata beside #F1F5F9 chips and cards, and that pair is 4.34:1 (D5). So `--muted` is #F8FAFC (D4), and a chip on `--secondary` (#F1F5F9) has foreground text (D6).
3. **Inputs have a #64748B border** (`--input`). DESIGN.md's #E2E8F0 is 1.23:1 against white (D15), and white 10% is 1.29:1 against the night ground (N11), both under 3:1. They stay as `--border`, for dividers and cards, which identify no control.
4. **The day has an error color, #B91C1C** (D14, D19), which DESIGN.md lacks. The night's is the front matter's `error`, #FFB4AB (N10, N15).
5. **Text sits in the overlay's bottom half.** DESIGN.md says the gradient gives white titles full contrast; over a white photo, white text reaches 4.5:1 only from 48.1% of the height down, and 3:1 from 31.8% (Elevation).
6. **Radius keeps Tailwind's names.** DESIGN.md's `rounded` keys give the same values other names: its `DEFAULT` is Tailwind's `lg`, its `lg` is Tailwind's `2xl`. Its own Shapes section and shadcn's files already speak Tailwind's names, so the scale stays Tailwind's default (Shape).
7. **Spacing keeps Tailwind's numeric scale.** DESIGN.md's `space-*` are steps of it, 0.25rem each, so they get no names of their own (Space and layout).
8. **One ghost border, white 10%.** DESIGN.md gives 10% to 15%, 12% and 20% for borders on dark surfaces. They identify no control, so one value, `--border`, is enough.
9. **One red, #DC2626.** DESIGN.md's Primary is "#DC2626 / #E52427"; the hover (#B91C1C) and every checked pair are #DC2626's. #E52427 stays in the logo's SVG.
10. **Text over the heroes' and the sign-in's photos sits on a veil of 70% or more, in white only** (#135). The prototype's gradient varies behind the text, with muted gray; over a white photo, muted gray under a 70% veil is 2.78:1 (G6). The gradient stays on the rest of the photo.

## Colors

Day is `:root`, night is `.dark` (SKILL.md, Tones). `@theme inline` exposes each variable as a color: `--color-background: var(--background)`, and so on, `--color-primary-hover` and `--color-secondary-hover` included.

| Variable | Day | Night | DESIGN.md |
|---|---|---|---|
| `--background` | #FFFFFF | #0B111E | Canvas Light; Secondary, the night ground of the header (its default tone), hero, featured course and footer |
| `--foreground` | #0F172A | #FFFFFF | On-Light Primary; On-Dark Primary |
| `--card`, `--popover` | #FFFFFF | #1E293B | Tertiary: cards and modals at night |
| `--card-foreground`, `--popover-foreground`, `--secondary-foreground`, `--accent-foreground` | #0F172A | #FFFFFF | as `--foreground` |
| `--primary` | #DC2626 | #DC2626 | Primary: calls to action, status tags, active progress, focus |
| `--primary-foreground` | #FFFFFF | #FFFFFF | the Primary CTA's text |
| `--primary-hover` | #B91C1C | #B91C1C | the Primary CTA's hover |
| `--secondary` | #F1F5F9 | rgb(255 255 255 / 0.1) | Secondary Light; Secondary Dark (Ghost) |
| `--secondary-hover` | #E2E8F0 | rgb(255 255 255 / 0.18) | their hovers |
| `--muted` | #F8FAFC | #1E293B | the search field's gray; Tertiary |
| `--muted-foreground` | #64748B | #94A3B8 | On-Light Secondary; On-Dark Secondary: authors, durations, metadata |
| `--accent` | #F1F5F9 | rgb(255 255 255 / 0.1) | hovers of the generated components |
| `--destructive` | #B91C1C | #FFB4AB | errors (divergence 4) |
| `--border` | #E2E8F0 | rgb(255 255 255 / 0.1) | Borders & Divisores, ghost borders (divergence 8) |
| `--input` | #64748B | #64748B | inputs' border (divergence 3) |
| `--ring` | #DC2626 | #DC2626 | the focus line |

`--radius` stays at 0.5rem, for any generated class that reads it directly.

`:root` also declares `color-scheme: light` and `.dark` declares `color-scheme: dark`, so the native controls and the scrollbars take the section's tone (C1.4); a native checkbox carries `accent-primary`.

- DESIGN.md's Secondary Light and Ghost buttons are one variant, shadcn's `secondary`, in the day and in the night tone. At night it adds `dark:border-border`, the ghost border.
- #070B13 (Canvas Dark) is the overlay's end, not a ground (Left out).
- Red as text: any size on the day's grounds (D12, D13); on the night's, large text only (N9, N9L), so a `label-caps` kicker there is foreground or muted-foreground.

## Checked pairs

Computed with the WCAG 2.x formula; a translucent color is first composited over what lies under it, and the Colors column shows the result. A row that fails is kept when a divergence or a rule cites it.

### Text

| Pair | Tone | Use | Colors | Ratio | Minimum | Passes |
|---|---|---|---|---|---|---|
| D1 | day | foreground on background | #0F172A on #FFFFFF | 17.85:1 | 4.5:1 | yes |
| D2 | day | foreground on muted (search field) | #0F172A on #F8FAFC | 17.06:1 | 4.5:1 | yes |
| D3 | day | muted-foreground on background (metadata in `body-sm`) | #64748B on #FFFFFF | 4.76:1 | 4.5:1 | yes |
| D4 | day | muted-foreground on muted | #64748B on #F8FAFC | 4.55:1 | 4.5:1 | yes |
| D5 | day | muted-foreground on secondary (a chip) | #64748B on #F1F5F9 | 4.34:1 | 4.5:1 | **no** |
| D6 | day | secondary-foreground on secondary (Secondary Light) | #0F172A on #F1F5F9 | 16.30:1 | 4.5:1 | yes |
| D7 | day | secondary-foreground on secondary-hover | #0F172A on #E2E8F0 | 14.48:1 | 4.5:1 | yes |
| D8 | both | primary-foreground on primary (CTA in `label-md`) | #FFFFFF on #DC2626 | 4.83:1 | 4.5:1 | yes |
| D9 | both | primary-foreground on primary-hover | #FFFFFF on #B91C1C | 6.47:1 | 4.5:1 | yes |
| D10 | day | primary-foreground on primary at 80%, shadcn's hover | #FFFFFF on #E35151 | 3.77:1 | 4.5:1 | **no** |
| D11 | both | white on #E52427, the logo's red | #FFFFFF on #E52427 | 4.55:1 | 4.5:1 | yes |
| D12 | day | primary as text on background | #DC2626 on #FFFFFF | 4.83:1 | 4.5:1 | yes |
| D13 | day | primary as text on muted | #DC2626 on #F8FAFC | 4.62:1 | 4.5:1 | yes |
| D14 | day | destructive on background | #B91C1C on #FFFFFF | 6.47:1 | 4.5:1 | yes |
| D19 | day | destructive on muted | #B91C1C on #F8FAFC | 6.18:1 | 4.5:1 | yes |
| N1 | night | foreground on background | #FFFFFF on #0B111E | 18.87:1 | 4.5:1 | yes |
| N2 | night | foreground on #070B13, the overlay's end | #FFFFFF on #070B13 | 19.69:1 | 4.5:1 | yes |
| N3 | night | muted-foreground on background | #94A3B8 on #0B111E | 7.36:1 | 4.5:1 | yes |
| N4 | night | muted-foreground on card | #94A3B8 on #1E293B | 5.71:1 | 4.5:1 | yes |
| N5 | night | foreground on card and popover | #FFFFFF on #1E293B | 14.63:1 | 4.5:1 | yes |
| N6 | night | foreground on secondary (Ghost) | #FFFFFF on #232935 | 14.61:1 | 4.5:1 | yes |
| N7 | night | foreground on secondary-hover | #FFFFFF on #373C47 | 11.08:1 | 4.5:1 | yes |
| N8 | night | muted-foreground on #070B13 | #94A3B8 on #070B13 | 7.68:1 | 4.5:1 | yes |
| N9 | night | primary as text on background | #DC2626 on #0B111E | 3.91:1 | 4.5:1 | **no** |
| N9L | night | primary as large text on background | #DC2626 on #0B111E | 3.91:1 | 3:1 | yes |
| N10 | night | destructive on background | #FFB4AB on #0B111E | 11.11:1 | 4.5:1 | yes |
| N15 | night | destructive on card and popover | #FFB4AB on #1E293B | 8.62:1 | 4.5:1 | yes |
| N16 | night | foreground on the start of Nossa Fé's last block's gradient | #FFFFFF on #0E1726 | 17.96:1 | 4.5:1 | yes |
| N17 | night | foreground on the gradient's middle | #FFFFFF on #142035 | 16.31:1 | 4.5:1 | yes |
| N18 | night | muted-foreground on the gradient's start | #94A3B8 on #0E1726 | 7.00:1 | 4.5:1 | yes |
| N19 | night | muted-foreground on the gradient's middle | #94A3B8 on #142035 | 6.36:1 | 4.5:1 | yes |
| N20 | night | primary as small text on the gradient's start | #DC2626 on #0E1726 | 3.72:1 | 4.5:1 | **no** |
| N21 | night | primary as small text on the gradient's middle | #DC2626 on #142035 | 3.38:1 | 4.5:1 | **no** |

### Controls and states (1.4.11)

| Pair | Tone | Use | Colors | Ratio | Minimum | Passes |
|---|---|---|---|---|---|---|
| D15 | day | #E2E8F0 as an input's border, on background | #E2E8F0 on #FFFFFF | 1.23:1 | 3:1 | **no** |
| D16 | day | input's border on background | #64748B on #FFFFFF | 4.76:1 | 3:1 | yes |
| N11 | night | white 10% as an input's border, on background | #232935 on #0B111E | 1.29:1 | 3:1 | **no** |
| N12 | night | input's border on background | #64748B on #0B111E | 3.96:1 | 3:1 | yes |
| D18 | day | shadcn's ring at 50%, on background | #EE9393 on #FFFFFF | 2.29:1 | 3:1 | **no** |
| N14 | night | shadcn's ring at 50%, on background | #741C22 on #0B111E | 1.73:1 | 3:1 | **no** |
| F1 | both | focus line touching a primary button, hence the band | #DC2626 on #DC2626 | 1.00:1 | 3:1 | **no** |
| F2 | day | focus line on its band, the background | #DC2626 on #FFFFFF | 4.83:1 | 3:1 | yes |
| F3 | night | focus line on its band, the background | #DC2626 on #0B111E | 3.91:1 | 3:1 | yes |
| F4 | day | focus line on muted around it | #DC2626 on #F8FAFC | 4.62:1 | 3:1 | yes |
| F5 | day | focus line on secondary around it | #DC2626 on #F1F5F9 | 4.41:1 | 3:1 | yes |
| F6 | night | focus line on card around it | #DC2626 on #1E293B | 3.03:1 | 3:1 | yes |
| F7 | night | focus line on secondary around it | #DC2626 on #232935 | 3.02:1 | 3:1 | yes |
| F8 | day | menu item's accent highlight on popover | #F1F5F9 on #FFFFFF | 1.10:1 | 3:1 | **no** |
| F9 | night | menu item's accent highlight on popover | #353E4F on #1E293B | 1.36:1 | 3:1 | **no** |
| F10 | day | menu item's primary highlight on popover | #DC2626 on #FFFFFF | 4.83:1 | 3:1 | yes |
| F11 | night | menu item's primary highlight on popover | #DC2626 on #1E293B | 3.03:1 | 3:1 | yes |
| F12 | day | command item's muted highlight on popover | #F8FAFC on #FFFFFF | 1.05:1 | 3:1 | **no** |
| F13 | night | command item's muted highlight on popover | #1E293B on #1E293B | 1.00:1 | 3:1 | **no** |
| N22 | night | "Minha conta"'s avatar icon (primary) on its circle (secondary over background) | #DC2626 on #232935 | 3.02:1 | 3:1 | yes |
| N23 | night | the same red icon with the ghost button's hover (muted) under the circle, hence the icon turns white | #DC2626 on #353E4F | 2.23:1 | 3:1 | **no** |
| N24 | night | the icon in foreground on that hover | #FFFFFF on #353E4F | 10.75:1 | 3:1 | yes |

### Over a photo

The worst photo for each pair: black under a light element, white under a dark one.

| Pair | Use | Colors | Ratio | Minimum | Passes |
|---|---|---|---|---|---|
| G1 | play icon (primary) on the glass, over a black photo | #DC2626 on #D9D9D9 | 3.41:1 | 3:1 | yes |
| G2 | play icon (primary) on the glass, over a white photo | #DC2626 on #FFFFFF | 4.83:1 | 3:1 | yes |
| G3 | foreground on the night pill (background at 70%), over a white photo | #FFFFFF on #545862 | 7.09:1 | 4.5:1 | yes |
| G4 | the same pill at 60%, its floor | #FFFFFF on #6D7078 | 4.95:1 | 4.5:1 | yes |
| G5 | foreground on the veil (background at 70%) of a hero or the sign-in, over a white photo | #FFFFFF on #545862 | 7.09:1 | 4.5:1 | yes |
| G6 | muted-foreground on the same veil | #94A3B8 on #545862 | 2.78:1 | 4.5:1 | **no** |

The cinematic overlay over a white photo, under white text: 1.55:1 at the top, 4.73:1 at half its height, 17.91:1 at the bottom. It reaches 4.5:1 at 48.1% of the height and 3:1 at 31.8%.

## Type

Each token is a `--text-<name>` in `@theme static`, with its line height, letter spacing and weight, so the class `text-<name>` sets all four. Sizes are in rem (px ÷ 16):

```css
@theme static {
  --text-display-hero: 3.25rem;
  --text-display-hero--line-height: 3.75rem;
  --text-display-hero--letter-spacing: -0.03em;
  --text-display-hero--font-weight: 700;
}
```

| Token | Size / line height | Weight | Tracking | Family | Large text |
|---|---|---|---|---|---|
| `display-hero` | 3.25rem / 3.75rem (52/60px) | 700 | -0.03em | `font-display` | yes |
| `display-hero-mobile` | 2.125rem / 2.5rem (34/40px) | 700 | -0.02em | `font-display` | yes |
| `headline-xl` | 2.5rem / 3rem (40/48px) | 600 | -0.025em | `font-display` | yes |
| `headline-xl-mobile` | 1.75rem / 2.125rem (28/34px) | 600 | -0.02em | `font-display` | yes |
| `headline-lg` | 1.875rem / 2.375rem (30/38px) | 600 | -0.02em | `font-display` | yes |
| `headline-md` | 1.375rem / 1.75rem (22/28px) | 600 | -0.015em | `font-display` | no |
| `headline-sm` | 1.125rem / 1.5rem (18/24px) | 700 | none | `font-sans` | no |
| `body-xl` | 1.125rem / 1.75rem (18/28px) | 400 | none | `font-sans` | no |
| `body-md` | 0.9375rem / 1.375rem (15/22px) | 400 | none | `font-sans` | no |
| `body-sm` | 0.8125rem / 1.125rem (13/18px) | 400 | none | `font-sans` | no |
| `label-md` | 0.8125rem / 1rem (13/16px) | 600 | 0.01em | `font-sans` | no |
| `label-caps` | 0.6875rem / 0.875rem (11/14px) | 700 | 0.08em | `font-sans` | no |

- `font-display` is Epilogue and `font-sans` Plus Jakarta Sans, the body's default (SKILL.md, Fonts). Both have a fallback stack, `ui-sans-serif, system-ui, sans-serif`, since the global error page writes its own `<html>`, without next/font's variables.
- The base layer sets `font-display` on `h1`, `h2` and `h3`. A title that uses a token of `font-sans`, such as `headline-sm`, carries `font-sans` in its own class.
- `cn` (`@/ui/primitives/utils`) knows the 12 text tokens, and also `shadow-card-hover` and `max-w-content`. A text token replaces the size and the line height of an earlier `text-sm`, but not the weight nor the letter spacing: a `font-medium` on the same element still holds.
- A token with a mobile variant takes it below `md`: `text-display-hero-mobile md:text-display-hero`.
- `label-caps` adds `uppercase`. The text itself is written in normal case, so that a screen reader reads words, not letters.
- Large text is 24px and up, or 18.66px at weight 700: `headline-md` (22px at 600) and `headline-sm` (18px at 700) fall short.

## Shape

Tailwind's default radius scale, unchanged (divergence 6):

| DESIGN.md | Value | Class | Use |
|---|---|---|---|
| `sm` | 0.25rem | `rounded-sm` | small details |
| `DEFAULT` | 0.5rem | `rounded-lg` | buttons ("8px a 10px") |
| `md` | 0.75rem | `rounded-xl` | the header's search field ("10px a 12px") |
| `lg` | 1rem | `rounded-2xl` | course cards |
| `xl` | 1.5rem | `rounded-3xl` | track cards |
| `full` | 9999px | `rounded-full` | pills, badges, the play button |

## Space and layout

- **Spacing:** DESIGN.md's steps on Tailwind's scale (divergence 7): `space-xs` 1, `space-sm` 2, `space-md` 4, `space-lg` 6, `space-xl` 10, `space-2xl` 16, `space-3xl` 24. So `p-6` is `space-lg`.
- **Grid:** `grid-cols-4 md:grid-cols-8 xl:grid-cols-12`, gutters `gap-4 xl:gap-6`, page margins `px-5 md:px-8 xl:px-12`. Tailwind's `md` (48rem) and `xl` (80rem) are DESIGN.md's 768px and 1280px.
- **Width:** `--container-content: 82.5rem` (1320px) in `@theme static`, used as `mx-auto max-w-content`.
- **Night sections** have `py-24` (`space-3xl`).

## Elevation

- **Overlay:** a utility in `globals.css`, `@utility overlay-cinematic { background-image: linear-gradient(180deg, rgb(11 17 30 / 0.2) 0%, rgb(7 11 19 / 0.95) 100%); }`. Text over it sits in its bottom half (divergence 5), and the frame carries `dark`.
- **Veil** (heroes and sign-in, divergence 10): `background` at 70% or more behind the text, in the frame's night tone, and the text is `text-foreground` only (G5, G6).
- **Card hover**, on the day's cards: `--shadow-card-hover: 0 12px 30px -10px rgb(11 17 30 / 0.08)` in `@theme static`. At rest the card has `border border-border`; on hover, `hover:shadow-card-hover motion-safe:hover:-translate-y-0.75`, a 3px lift, with `transition duration-150`.
- **Play button:** `rounded-full bg-white/85 backdrop-blur-md`, the one literal color, since the glass is white in either tone (`blur-md` is 12px). Its icon is `text-primary` (G1, G2).
- **Pill over a photo:** in the frame's night tone, `bg-background/70 text-foreground` in `label-caps` (G3; 60% is the floor, G4).

## Left out

- #E52427, which stays in the logo's SVG (divergence 9).
- #070B13 as a ground: it is the overlay's end, and R2's lesson page will decide on it.
- The front matter's tokens (divergence 1).
- The init's `--chart-*` and `--sidebar-*` variables: they come with their components, and their pairs join Checked pairs then.
