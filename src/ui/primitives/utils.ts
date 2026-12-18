import { createCn } from "cn/config";

// The class merge of the primitives and the features, which knows the theme's
// own tokens (TOKENS.md). The stock merge takes a name it does not know for a
// colour: a type token would cancel the text colour beside it and survive a
// plain size, and so would the card's shadow and the content's width.

// The type tokens, as `text-<name>` classes (TOKENS.md, Type).
const typeTokens = [
  "display-hero",
  "display-hero-mobile",
  "headline-xl",
  "headline-xl-mobile",
  "headline-lg",
  "headline-md",
  "headline-sm",
  "body-xl",
  "body-md",
  "body-sm",
  "label-md",
  "label-caps",
];

export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: typeTokens }],
      shadow: [{ shadow: ["card-hover"] }],
      "max-w": [{ "max-w": ["content"] }],
    },
  },
});
