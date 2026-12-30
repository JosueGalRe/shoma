# Loom Context

This document outlines the architecture, conventions, and technical decisions for the `loom` package.

## Architecture Overview

Loom follows a **feature-driven structure**. Logic is grouped by domain rather than technical type.

- `src/features/`: Domain-driven modules (e.g., `lobby`, `champ-select`).
- `src/components/`: Shared UI primitives and layout components.
- `src/core/`: Cross-cutting runtime logic (relay, LCU parsers, navigation state machine, query adapter, global stores).
- `src/routes/`: Screen entry components rendered by the internal navigation state machine.
- `src/lib/`: Shared utilities and helper functions.
- `src/constants/`: Static domain constants and configuration.

### File Naming Conventions

Files must use `kebab-case`. Supporting files for a module or component use specific suffixes:

- `-types.ts`: Type definitions.
- `-utils.ts`: Local helper functions.
- `-test.ts` / `-test.tsx`: Unit and integration tests.

## Component Conventions

### Structure

- **One component per file**: Do not declare auxiliary components in the same file.
- **Supporting files**: Extract types and utils to their respective suffixed files.
- **Complex components**: Use a subfolder pattern when a component grows too large for a single file:
  ```txt
  component/
  ├── index.tsx (exports the component)
  ├── types.ts
  ├── utils.ts
  └── component-test.tsx
  ```

### Implementation

- Prefer `function` declarations for top-level components.
- Use `props: ComponentNameProps` for typing props, declared outside the function.
- Never destructure component `props` (preserves Solid 2 reactivity; enforced by `eslint-plugin-solid`).

## Style Conventions

Loom styles with **StyleX** (`attrs(...)` in Solid JSX so StyleX emits `class`) over the `@shoma/ui` design system (Kobalte 2 + Solid 2 components, tokens in `tokens/*.stylex.ts`).

- **`create` in the component's file**: `stylex/no-unused` skips exported styles, so there are no `-styles.ts` files.
- **Semantic tokens**: Use the `color` vars, not `palette`.
- **Base reset**: `src/styles.css` holds the base reset in a `reset` layer that StyleX always beats.

## TypeScript Conventions

- **No `any`**: Use `unknown` or specific types. `no-explicit-any` is enforced by Oxlint.
- **No Type Assertions**: Avoid `as SomeType`. Use narrowing, type guards, or schema validation.
- **No Nested Ternaries**: Use `if/else`, helper functions, or typed maps instead.
- **Curly Braces**: Required for all blocks (`if`, `while`, `for`, etc.).
- **Functions**: Prefer `function` declarations over arrow functions for top-level logic.
- **Arrow Functions**: Must always use curly braces and explicit `return` (except StyleX dynamic style factories).
- **Imports**: Use `import type` for type-only imports. One type per import line is preferred.

## State Management

- **Solid Signal Stores (`createSolidStore` / `createPersistedStore`)**: Used in `src/core/state/` for global or shared client state with fine-grained per-field signals, `getState()`, `setState()`, and `subscribe()`.
- **TanStack Query (`@/core/query`)**: Non-suspending Solid 2 adapter wrapping `QueryObserver` / `MutationObserver` for server state, fetching, and synchronization with the LCU.
- **Local State**: Use Solid `createSignal`, `createMemo`, and `createEffect` for state that doesn't need to be shared.

### Store Conventions

- **Small and Focused**: Avoid monolithic stores.
- **Selectors**: Declare selectors as `function` declarations for better performance and testability.

## Navigation

Loom uses an internal history-backed navigation state machine (`src/core/navigation/`).

- **URL Stability**: Screen transitions push entries onto `window.history` while keeping `pathname` at `/` (and preserving `?code=` / `?sim` query parameters).
- **Private Helpers**: Files or folders within `src/routes/` that are screen-local helpers are prefixed with `-` (e.g., `-components/`, `-hooks/`).
- **View Transitions**: Screen changes run through `document.startViewTransition` when supported, with overlay history (Social) coordinated via `useSocialHistory`.

## Data Validation

**Valibot** is the primary library for data validation.

- **External Data**: Validate all data coming from the LCU or external APIs.
- **Params**: Validate pairing codes and search parameters.
- **Schemas**: Keep schemas close to the domain they validate.

## Constants

- **Domain Values**: Static values with domain meaning (e.g., game phases, event names) live in `src/constants/`.
- **Feature-Local**: UI-only strings that appear once can stay in the component, but functional strings (keys, statuses) should be extracted to feature-local constants.

## Testing

- **Vitest**: Primary runner for unit and integration tests (`@solidjs/testing-library` + `jsdom`).
- **Playwright**: Used for E2E testing (`*.pw.ts`).
- **Suffix**: Use `-test.ts` or `-test.tsx` for Vitest files.
- **Behavior-Level**: Prefer testing behavior and outcomes over implementation details.
- **Colocation**: Colocate tests with the source code whenever possible.

## Exceptions Registry

| Pattern / File    | Exception        | Justification                                                                                          |
| :---------------- | :--------------- | :----------------------------------------------------------------------------------------------------- |
| `as const`        | Type assertion   | Allowed for constant literal objects to ensure literal type inference.                                 |
| Browser API Mocks | Type flexibility | Tests may require `any` or assertions when mocking complex browser APIs (e.g., `crypto`, `WebSocket`). |
