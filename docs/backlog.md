# Backlog

Active product roadmap and deferred technical debt for Sho'ma. Ordered by priority within each section.
Updated: 2027-01-01.

## Validation & Technical Debt

### 3. Champ-select post-rewrite validation

Validate remaining real-client flows in Loom:

- Champion Cards choice flow (`subset-champion-list` read path is wired; verify the card CHOICE mutation on a live client).
- Skin / summoner spell `my-selection` PATCH.
- ARAM bench swap.

Capture with `pnpm run sim:capture` if anything misbehaves.

### 4. Remaining minor dependency hygiene

- Drop scoped `pnpm-workspace.yaml` overrides (`eslint-plugin-solid>parse5`, `workbox-build>glob`) once upstream releases adopt `parse5@^8.1.1` and `glob@^15.0.21`.
- Keep `tsrs` pinned at `7.1.0` until `@effect/tsgo` adds support for `7.1.1+`.
