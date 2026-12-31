# Security Policy

## Dependabot Alert Handling

### Legacy Code (`legacy/web`, `legacy/rift`, `legacy/conduit`)

Legacy applications are **preserved as historical reference only**. They are not:

- Built, served, or deployed in CI/CD (`conduit` workflow only touches modern stack)
- Included in the pnpm workspace (`pnpm-workspace.yaml` excludes `legacy/*`)
- Referenced in Docker, Cloudflare, or release scripts
- Executed in production or development environments

All Dependabot alerts for legacy dependencies have been reviewed and dismissed with reason **`tolerable_risk`** (previously `not_used`). The rationale: legacy code is reference-only and not deployed, so runtime exploitation is not possible. Individual dependencies may still be technically "used" within legacy source (e.g., `ws`, `jsonwebtoken`, `node-rsa`, `System.Net.Http`), but the containing applications have no active execution path.

#### Exceptions requiring attention

- **`node-rsa`** in `legacy/web` is a runtime dependency for RSA handshake encryption. Webpack 4 may bundle crypto polyfills (`sha.js`, `cipher-base`, `pbkdf2`, `elliptic`). While the static app is not served, this is the one edge case where "not used" was imprecise. Dismissed as `tolerable_risk` with explicit note.
- **`ws`**, **`jsonwebtoken`**, **`jws`**, **`body-parser`** in `legacy/rift` are runtime dependencies for an Express/WebSocket server. `legacy/rift` is not deployed, so risk is tolerated.
- **`System.Drawing.Common`** and **`System.Net.Http`** in `legacy/conduit` are referenced in the WPF project. The application is not built or distributed.

### Modern Stack (`loom`, `leyline`, `conduit`)

#### Resolved

- **vite false positives** (alerts #217–#229, #236, #251, #252): Dependabot flags `vite` in `loom/package.json`. The workspace overrides this to `@voidzero-dev/vite-plus-core` via `pnpm-workspace.yaml`, so the flagged vite version is never installed. These alerts were dismissed as **`inaccurate`**.

#### Active

| Package         | Version   | Severity | Advisory            | Status                                                                                            |
| --------------- | --------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------- |
| `rustls-webpki` | `0.102.8` | **HIGH** | GHSA-82j2-j2ch-gfr8 | **DISMISSED** — tolerable_risk; [irelia PR #19](https://github.com/AlsoSylv/Irelia/pull/19) filed |
| `rustls-webpki` | `0.102.8` | MEDIUM   | GHSA-pwjx-qhcg-rvj4 | **DISMISSED** — tolerable_risk; [irelia PR #19](https://github.com/AlsoSylv/Irelia/pull/19) filed |
| `rustls-webpki` | `0.102.8` | LOW      | GHSA-965h-392x-2mh5 | **DISMISSED** — tolerable_risk; [irelia PR #19](https://github.com/AlsoSylv/Irelia/pull/19) filed |
| `rustls-webpki` | `0.102.8` | LOW      | GHSA-xgp8-3hg3-c2mh | **DISMISSED** — tolerable_risk; [irelia PR #19](https://github.com/AlsoSylv/Irelia/pull/19) filed |

#### rustls-webpki

`rustls-webpki@0.102.8` is pulled in by `irelia@0.11.2` (via `^0.102.4`). `irelia` is a build dependency that uses `rustls-webpki` during code generation (`build.rs`). The latest `irelia` release (`0.11.2`, 2026-05-14) still pins `rustls-webpki ^0.102.4`. We have aligned `Cargo.toml` to `irelia = "0.11.2"`, but this does not resolve the advisory.

**Resolution path (2026-07-30):** upstream PR [AlsoSylv/Irelia#19](https://github.com/AlsoSylv/Irelia/pull/19) bumps the pin to `0.103.13` (drop-in: `build.rs` only uses `anchor_from_trusted_cert`, unchanged in 0.103). Until it merges and ships in an irelia release, the four alerts are dismissed as `tolerable_risk`: `irelia` only uses webpki during build-time code generation for LCU local connections (`127.0.0.1`), so the runtime attack surface is negligible.

## pnpm audit

```bash
pnpm audit --prod
```

Runs clean on the modern workspace. Legacy directories are excluded from the pnpm workspace and therefore not audited by this command.

## Cargo audit

```bash
cd conduit && cargo audit
```

Reports the open `rustls-webpki` advisories above. All others are resolved or dismissed.

## Last Review

- **Date:** 2026-07-29
- **Alerts reviewed:** 195 legacy + 15 vite false positives + 5 modern open
- **Dismissals renamed:** 172 from `not_used` → `tolerable_risk`
- **Second pass:** 31 new alerts since first review — 28 legacy (incl. 3 critical: tar CVE-2026-59873, websocket-driver CVE-2026-54466, shell-quote CVE-2026-9277) dismissed as `tolerable_risk`; 3 new vite false positives dismissed as `inaccurate`
