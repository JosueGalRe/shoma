# Updater smoke test

How to check that Conduit finds, offers and installs an update, and opens again.

**Never publish a version to try the updater.** Every installed Conduit reads the `latest.json` of the latest GitHub release, so a published version is offered to every user, and no client goes back to an older one. There's no test channel, and no flag or variable to change the address or the key. So the test has two parts: one with synthetic data, at any time, and one with a release that was already going to be published.

| What                                                                                          | Where                                                                                                          | Needs the owner's authorization |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| The tests that CI selects (its step for macOS and Windows in `.github/workflows/conduit.yml`) | Any Mac or Windows, or CI                                                                                      | No                              |
| `signed_packages` or `cargo test` whole, and the fixtures                                     | A guest: some tests start `osascript` or ask Windows's shell to open a file, and the fixtures open a window    | No                              |
| `release-conduit.sh --dry-run`                                                                | The Mac that releases. It changes no file, but fetches from GitHub and uses the session of `gh`                | Yes                             |
| `release-conduit.sh`                                                                          | The same Mac. It runs `cargo test` without filters, so also the tests that start `osascript`, and it publishes | Yes, for that version           |

## With synthetic data

Nothing here is published, signed or installed. In a guest, from `conduit/src-tauri/`:

```bash
cargo test --locked --features nsh-fixtures --test signed_packages
cargo run --locked --features nsh-fixtures -- --fixture update-flow
```

- `signed_packages` checks the manifest, the signatures, the versions and the replacement of an `.app`, with packages made of text and a throwaway key.
- `update-flow` goes from the offer to the restart, all in memory. The other fixtures of an update are `update-plain`, `update-downloading`, `update-unknown-size`, `update-error`, `update-not-installed`, `update-approval` and `settings-update`. They have no tray, stored data or single instance.

In `update-flow`:

1. The offer has the version, the date and the notes, which scroll.
2. **Later** closes it, and it doesn't come back by itself. **Check for updates**, in the settings, offers it again.
3. **Install now** shows the progress of the download and then the installation. The window goes, comes back 5 s later, and the settings say the new version.

This proves neither the real installer nor the update from a published version.

## With an authorized release

Only when the owner has decided to publish that version, for its own sake. Here N is that version and N−1 the latest one before it. For the first native version N−1 is 0.3.0, and N is whichever later one the owner says: the publisher refuses 0.3.0 and anything before it.

### Before

1. Finish the QA of the packages' code in guests, and have CI and `conduit-packages.yml` green on `main`.
2. In a clean guest of each system, install N−1 from its GitHub release, not from a build. Open it, link a phone, change the language, and turn on starting with the system.
3. From a Mac, on a clean `main` level with `origin/main` and with `gh` signed in, rehearse it:

   ```bash
   ./scripts/release-conduit.sh --bump minor --dry-run
   ```

   `--bump` is `patch`, `minor` or `major`, whichever gives N from the latest `conduit-v*` tag. It must end without errors and leave the worktree clean. Check the version, the tag and the notes, which users read in the offer.

### Publish

**This offers the version to every user.** The same command without `--dry-run`:

```bash
./scripts/release-conduit.sh --bump minor
```

It sets the version in `package.json`, `Cargo.toml`, `Cargo.lock` and `tauri.conf.json`, writes the notes in `CHANGELOG.md`, runs `cargo check` and the whole `cargo test`, commits, tags and pushes. Then it waits for the `publish` job and checks the release: its notes, its packages and `latest.json`. Don't edit a version or create the tag by hand.

If it fails, it undoes nothing. Before running it again, see whether the tag was pushed: the next version would count from it.

### After

In the guests of step 2, with N−1:

1. Quit it from the tray (**Quit**): closing the window leaves it running, and opening it again would only show it. Open it. It looks for updates by itself and offers N, with its date and notes.
2. **Later** closes the offer. Quit it from the tray and open it again: it doesn't offer N by itself.
3. **Settings → Check for updates** offers N again. Then **Install now** shows the progress, and Conduit opens again by itself.
4. The settings say N, and checking again finds nothing newer.
5. The code, the linked phone and starting with the system are as they were.

## The first native version

It's the first one after 0.3.0, the last with a webview (`lastClassicVersion` in `scripts/release-conduit-utils.ts`; confirm it before the rehearsal). Besides all of the above:

- The first line of the notes is the one about macOS 14. The script writes it, there and in every native version after, and refuses a release without it. Don't write it by hand.
- The offer, the progress and the installation are 0.3.0's own, in its webview. The first update that the native window makes is the one after.
- The language is the system's again, and no version counts as left for later: 0.3.0 kept both in its webview, and nothing reads them. The rest of step 5 stays.
- 0.3.0 offers it on any system. On macOS 13 or older it would replace the app with one that doesn't open: only the notes say so. On a Windows older than 10 1809 the installer refuses and changes nothing, but 0.3.0 has already closed and has to be opened again.
- If Conduit was started by the system, it comes back without its window, only in the tray.
