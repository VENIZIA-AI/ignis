# Code Style Standards

How do you keep a multi-package TypeScript codebase looking like one person wrote it? Shared conventions work like road signs: once you know the pattern, you can scan any unfamiliar file without guessing what a symbol does.

IGNIS ships its lint, format, and TypeScript rules in `@venizia/dev-configs`. Run `bun fmt` to format code and `bun lint` to check style rules automatically.

## Core Rules at a Glance

- **Names & layout:** Full words only; uppercase acronyms (`HTTP`, `URL`, `JSON`, `SQL`, `API`, `UID`, `IPC`, `GRPC`); `I` for interfaces, `T` for type aliases; `<name>.<role>.ts` files and `index.ts` barrels in every folder.
- **Functions & constants:** Named exports only; exported functions are static class members; every function takes one `opts` object (except type guards); block-body arrow functions locally; `ConstClass` with `UPPER_CASE` values instead of enums or raw string unions.
- **Control flow & async:** Braces on every block and `switch` case with a `default` branch; max 3 nesting levels; stand-alone `await`; no `await` on promise chains or `new X().method()`; no `async` inside React hooks.
- **Logging & errors:** `this.logger.for('method')` with `%s` for errors (never `console` or silent `catch`); throw with `getError` and `HTTP.ResultCodes.*` (never `new Error`).
- **Types:** No `any` or explicit casts; derive types; use `TNullable<T>`, `TValueOrPromise<T>`, and `TValueOrResolver<T>`.

## Sections

| Section | What It Covers |
| --- | --- |
| [Tooling](./tooling) | `bun lint`, `bun fmt`, and TypeScript setup |
| [Naming Conventions](./naming-conventions) | Identifiers, acronyms, folders, files, binding keys |
| [Type Safety](./type-safety) | Avoiding `any` and casts, derived types, generics |
| [Function Patterns](./function-patterns) | Exports, `opts` objects, verb prefixes, timing |
| [Route Definitions](./route-definitions) | Typed `RouteConfigs`, handlers, list responses |
| [Constants & Configuration](./constants-configuration) | `ConstClass`, default options, `AppEnvs` |
| [Control Flow & Organization](./control-flow) | Braces, switches, logging, `getError`, imports |
| [Async Style](./async-style) | Stand-alone `await`, promise rules, `Execution`, React hooks |
| [Advanced Patterns](./advanced-patterns) | Mixins, dynamic factories, value resolvers, builders, registries |
| [Documentation (TSDoc)](./documentation) | Inline comments and public API TSDoc |

## See Also

- [Architectural Patterns](../architectural-patterns) - High-level system design
- [Common Pitfalls](../common-pitfalls) - Frequent mistakes and fixes
