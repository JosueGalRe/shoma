# :satellite: Sho'ma

The League client. Except it's on your phone.

Sho'ma lets you control the League of Legends client from the lobby through champ select. Queue up, accept the match and lock in your champion from the safety of your toilet seat. You'll still need to get back to your desk for the game.

[Open Loom](https://app.shoma.lol) · [Sho'ma website](https://shoma.lol)

## How it works

```text
Phone              Relay              Your computer
Loom  <----------> Leyline <--------> Conduit <----> League client
      /mobile              /conduit           local LCU API
```

- **Loom** runs in your browser. Scan Conduit's QR code or enter its six-digit code, then approve the new device on your computer.
- **Leyline** registers Conduit and connects the two WebSockets. It routes messages using session metadata.
- **Conduit** sends your actions to the local League Client Update (LCU) API and returns responses and live events to Loom.

Loom and Conduit encrypt game data end to end. Leyline never sees your picks, chat or other game data in plaintext. See the [security policy](docs/security.md) for dependency advisories.

## Installing Conduit

Conduit is an independent, MIT-licensed app. We don't yet sign the installers with paid code-signing certificates for Windows or macOS, so your system may warn you about an unknown publisher. Only proceed if you trust the [official download](https://shoma.lol/#download).

- **Windows (SmartScreen):** Select **More info → Run anyway**.
- **macOS 14+ (Gatekeeper):** Move Shoma Conduit to Applications and try opening it once. Go to **System Settings → Privacy & Security → Open Anyway**. Alternatively, remove the quarantine flag for this app in Terminal: `xattr -dr com.apple.quarantine "/Applications/Shoma Conduit.app"`

Conduit verifies each automatic update's Minisign signature before installing it. You can also [inspect the source](conduit/src/) and [build Conduit yourself](conduit/README.md#building-packages).

## Repository layout

| Directory                                                    | What's inside                                                              |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [`landing/`](landing/README.md)                              | Public site at [shoma.lol](https://shoma.lol) (`@shoma/landing`)           |
| [`loom/`](loom/README.md)                                    | Mobile web app built with SolidJS 2, StyleX and `@shoma/ui`                |
| [`conduit/`](conduit/README.md)                              | Native Rust desktop bridge for Windows and macOS, with NSH and Tao         |
| [`leyline/`](leyline/README.md)                              | HTTP registration and WebSocket relay built with Elysia, Bun and Effect-TS |
| [`packages/ui/`](packages/ui/)                               | Shared components, fonts and design tokens built with Kobalte 2 and StyleX |
| [`packages/protocol-contract/`](packages/protocol-contract/) | Shared TypeScript types, schemas and protocol opcodes                      |

See [AGENTS.md](AGENTS.md) for repository conventions.

## Quick start

Install Node.js, `pnpm@12.31.0` and Bun. For Conduit, add stable Rust with Cargo and the [platform build tools](conduit/README.md#building-packages).

From the repository root:

```bash
pnpm install
pnpm run dev:loom --host localhost --port 5176 --strictPort
```

Open [Loom](http://localhost:5176) or browse the [UI catalog](http://localhost:5176/ui-kit.html) to try `@shoma/ui` components in isolation.

For the [landing page](http://localhost:5177), run `pnpm run dev:landing`. Its previews work without the League client.

### Simulate a League client

Open [Loom with `?sim`](http://localhost:5176/?sim) to pair automatically without Conduit or Leyline. Use the **SIM** panel to trigger a ready check or jump to champ select.

For real game data, run this from the repository root with SSH access to a Windows PC running the League client:

```bash
pnpm run sim:capture -- user@host
```

Keep `loom/.sim/captures.json` and the dev server private. The gitignored capture contains account names, friends and chats. Without a capture, requests for missing game data return 404.

### Connect to a real client

Open [`?sim=0`](http://localhost:5176/?sim=0) to turn off the simulator if you've used it. The setting persists across reloads.

Set `LEYLINE_JWT_SECRET` to a random secret in `leyline/.env` (see [Leyline setup](leyline/README.md)). For development, run Conduit and its full test suite in an isolated VM. The app uses the current user's stored data.

With Loom running, start each command in a separate terminal from the repository root:

```bash
pnpm run dev:leyline # HTTP and WebSockets on port 51001 by default
pnpm run dev:conduit # on the computer running League
```

The local URLs assume all three processes run on the same machine. Loom and Conduit must use the same relay. For overrides and pairing from a phone, see [Conduit's pairing guide](conduit/README.md#local-pairing).

## Development commands

| From the repository root | What it runs                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `pnpm run build`         | Build scripts for landing, Loom, Conduit, Leyline and `@shoma/protocol-contract`                            |
| `pnpm run test`          | Vitest for landing, Loom and `@shoma/ui`, Bun for Leyline and `@shoma/protocol-contract`, Cargo for Conduit |
| `pnpm run lint`          | Oxlint on landing, Loom, Leyline and `packages/`, with zero warnings allowed                                |
| `pnpm run fmt`           | Oxfmt checks for landing, Loom, Conduit and `packages/`; rewrites Leyline source and tests                  |
| `pnpm run fmt:check`     | Check formatting without writing files                                                                      |
| `pnpm run typecheck`     | `tsrs` for landing, Loom and Leyline, `cargo check` for Conduit                                             |

## Acknowledgments

- **Thijs Molendijk** ([@molenzwiebel](https://github.com/molenzwiebel)) — for creating [Mimic](https://github.com/molenzwiebel/Mimic), Sho'ma's spiritual predecessor and the inspiration for its architecture.
- **Querijn Heijmans** ([@Querijn](https://github.com/Querijn)) — for documenting and reverse-engineering the League client and sharing the [LCU starter kit](https://github.com/Querijn/lcu-starter-kit).
- **AlsoSylv** ([@AlsoSylv](https://github.com/AlsoSylv)) — for [Irelia](https://github.com/AlsoSylv/Irelia), a Rust client for the LCU API.
- **dysolix** ([@dysolix](https://github.com/dysolix)) — for [Hasagi](https://github.com/dysolix/hasagi-core) and [`@hasagi/types`](https://github.com/dysolix/hasagi-types), the LCU client bindings and generated TypeScript types.
- **WJZ-P** ([@WJZ-P](https://github.com/WJZ-P)) — for [Sona](https://github.com/WJZ-P/sona), whose asset resolution, fuzzy search, LCU normalization and query deduplication patterns we adapted.
- **CommunityDragon** ([@CommunityDragon](https://github.com/CommunityDragon)) — for [CDTB](https://github.com/CommunityDragon/CDTB) and the [CDN](https://raw.communitydragon.org/) that serves League data and artwork.
- **Riot Games** — for League of Legends and the LCU API.
- The open-source maintainers behind SolidJS, Kobalte, StyleX, Vite+, TanStack, NSH, Tao, Elysia, Effect-TS, Bun and Vitest.

## License

Sho'ma is released under the [MIT License](LICENSE). Pull requests welcome. :)
