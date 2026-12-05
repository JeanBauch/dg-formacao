# Dependabot pull requests

Source: spec #59, criterion B6.10.

The user reviews and merges the Dependabot pull requests, outside `/ship-ticket`, with the CI green (the repository ruleset).

A major update, or any update of Better Auth (its version is pinned, ADR-0008), goes through an agent session first. In that session the agent:

1. reads the release notes of the new version;
2. runs `pnpm test` and `pnpm test:e2e`;
3. comments the result on the pull request, before the merge.
