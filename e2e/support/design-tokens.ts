// The values the theme must have, typed by hand from the ui-design-system
// skill's TOKENS.md (C1.1). They are never computed from the theme: a test
// that read them from it could not disagree with it.

type Tone = { [variable: string]: string };

export const expectedColors: { day: Tone; night: Tone } = {
  day: {
    "--background": "#FFFFFF",
    "--foreground": "#0F172A",
    "--card": "#FFFFFF",
    "--card-foreground": "#0F172A",
    "--popover": "#FFFFFF",
    "--popover-foreground": "#0F172A",
    "--primary": "#DC2626",
    "--primary-foreground": "#FFFFFF",
    "--primary-hover": "#B91C1C",
    "--secondary": "#F1F5F9",
    "--secondary-foreground": "#0F172A",
    "--secondary-hover": "#E2E8F0",
    "--muted": "#F8FAFC",
    "--muted-foreground": "#64748B",
    "--accent": "#F1F5F9",
    "--accent-foreground": "#0F172A",
    "--destructive": "#B91C1C",
    "--border": "#E2E8F0",
    "--input": "#64748B",
    "--ring": "#DC2626",
  },
  night: {
    "--background": "#0B111E",
    "--foreground": "#FFFFFF",
    "--card": "#1E293B",
    "--card-foreground": "#FFFFFF",
    "--popover": "#1E293B",
    "--popover-foreground": "#FFFFFF",
    "--primary": "#DC2626",
    "--primary-foreground": "#FFFFFF",
    "--primary-hover": "#B91C1C",
    "--secondary": "rgb(255 255 255 / 0.1)",
    "--secondary-foreground": "#FFFFFF",
    "--secondary-hover": "rgb(255 255 255 / 0.18)",
    "--muted": "#1E293B",
    "--muted-foreground": "#94A3B8",
    "--accent": "rgb(255 255 255 / 0.1)",
    "--accent-foreground": "#FFFFFF",
    "--destructive": "#FFB4AB",
    "--border": "rgb(255 255 255 / 0.1)",
    "--input": "#64748B",
    "--ring": "#DC2626",
  },
};

// Each text token of TOKENS.md's Type table: its size and line height, its
// letter spacing (null: the table says none, so the token sets none) and its
// weight, as written there (sizes in rem).
type TypeToken = {
  size: string;
  lineHeight: string;
  letterSpacing: string | null;
  weight: string;
};

export const expectedTypeTokens: { [name: string]: TypeToken } = {
  "display-hero": {
    size: "3.25rem",
    lineHeight: "3.75rem",
    letterSpacing: "-0.03em",
    weight: "700",
  },
  "display-hero-mobile": {
    size: "2.125rem",
    lineHeight: "2.5rem",
    letterSpacing: "-0.02em",
    weight: "700",
  },
  "headline-xl": {
    size: "2.5rem",
    lineHeight: "3rem",
    letterSpacing: "-0.025em",
    weight: "600",
  },
  "headline-xl-mobile": {
    size: "1.75rem",
    lineHeight: "2.125rem",
    letterSpacing: "-0.02em",
    weight: "600",
  },
  "headline-lg": {
    size: "1.875rem",
    lineHeight: "2.375rem",
    letterSpacing: "-0.02em",
    weight: "600",
  },
  "headline-md": {
    size: "1.375rem",
    lineHeight: "1.75rem",
    letterSpacing: "-0.015em",
    weight: "600",
  },
  "headline-sm": {
    size: "1.125rem",
    lineHeight: "1.5rem",
    letterSpacing: null,
    weight: "700",
  },
  "body-xl": {
    size: "1.125rem",
    lineHeight: "1.75rem",
    letterSpacing: null,
    weight: "400",
  },
  "body-md": {
    size: "0.9375rem",
    lineHeight: "1.375rem",
    letterSpacing: null,
    weight: "400",
  },
  "body-sm": {
    size: "0.8125rem",
    lineHeight: "1.125rem",
    letterSpacing: null,
    weight: "400",
  },
  "label-md": {
    size: "0.8125rem",
    lineHeight: "1rem",
    letterSpacing: "0.01em",
    weight: "600",
  },
  "label-caps": {
    size: "0.6875rem",
    lineHeight: "0.875rem",
    letterSpacing: "0.08em",
    weight: "700",
  },
};

// TOKENS.md, Elevation: the day's card on hover.
export const expectedCardHoverShadow = "0 12px 30px -10px rgb(11 17 30 / 0.08)";

// TOKENS.md, Space and layout: the content's width, 1320px.
export const expectedContainerContent = "82.5rem";
