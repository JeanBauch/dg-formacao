// The tag of the tests that run on Chromium, Firefox and WebKit, not on
// Chromium alone (C1.7). The tests take it through `threeEngines` in
// e2e/support/test.ts, and the config's `grep` of the two other engines is made
// from it, so the two cannot drift apart.
export const threeEnginesTag = "@three-engines";
