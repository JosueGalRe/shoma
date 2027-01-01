# Security Policy

## Dependabot Alert Handling

### Resolved

- **Legacy code (`legacy/web`, `legacy/rift`, `legacy/conduit`)** — Removed from the repository on 2027-01-01 along with its Dependabot entries in `.github/dependabot.yml`.
- **`rustls-webpki@0.102.8` (GHSA-82j2-j2ch-gfr8, GHSA-pwjx-qhcg-rvj4, GHSA-965h-392x-2mh5, GHSA-xgp8-3hg3-c2mh)** — Resolved on 2027-01-01 by removing the unused `irelia` dependency from `conduit/Cargo.toml`. Conduit now only uses `rustls-webpki` `0.103.x` via `reqwest`.
- **`vite` false positives** (alerts #217–#229, #236, #251, #252) — Dependabot flags `vite` in `loom/package.json`. The workspace overrides this to `@voidzero-dev/vite-plus-core` via `pnpm-workspace.yaml`, so the flagged `vite` version is never installed. These alerts were dismissed as **`inaccurate`**.

## Audits

### pnpm audit

```bash
pnpm audit --prod
```

Runs clean on the workspace.

### Cargo audit

```bash
cd conduit && cargo audit
```

## Last Review

- **Date:** 2027-01-01
- Removed `legacy/` and unused `irelia` (`rustls-webpki@0.102.8`) from `conduit/`.
