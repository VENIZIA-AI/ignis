# A browser or React frontend

Shipping browser libraries or React apps? Default IGNIS presets target backend code; switch to the browser tier for plain browser packages, or the React tier (which builds on browser) for React apps:

| Setting | Backend | Browser | React |
| --- | --- | --- | --- |
| Preset in `oxlint.config.ts` | `BaseLintConfig` | `BrowserLintConfig` | `ReactLintConfig` |
| `tsconfig.json` extends | `tsconfig.common.json` | `tsconfig.browser.json` | `tsconfig.react.json` |

React, hooks, and accessibility rules run natively in `bun lint` with zero extra plugins:

```ts
// .configs/linters/oxlint.config.ts
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
```

## The browser tier

Adds two safeguards over the backend preset:

- **`no-restricted-properties`:** bans `crypto.randomUUID` (`undefined` on plain-HTTP origins and WebViews). Use `UUIDV4Generator.generate()` from `@venizia/ignis-helpers/uuid`.
- **`tsconfig.browser.json`:** sets `lib: ["ES2025", "DOM", "DOM.Iterable"]`, `types: []` (blocks Bun types from `dist`), `moduleResolution: "bundler"`, and `verbatimModuleSyntax: true`.

## The React tier

Adds these on top of the browser tier:

| Addition | Scope and behavior |
| --- | --- |
| React correctness (13 rules) and `jsx-a11y` (15 rules) | `error` in `.jsx`/`.tsx` |
| `@venizia/no-leaked-render` | `error` in `.jsx`/`.tsx` (`--fix`); `{count && <X />}` draws `0` - write `count ? <X /> : null` |
| `react/rules-of-hooks`, `react/exhaustive-deps` | `error` in all source files |
| `@venizia/no-async-hook-callback` | `error` in TS files; no `async`/`await` callback directly inside `use...` |
| `@venizia/effect-cleanup-consistency` | `error` in TS files; `useEffect`/`useLayoutEffect`/`useInsertionEffect` returns cleanup on every path or none |
| `@venizia/react-import-first` | `error` in TS files (`--fix`); `import React from 'react'` (or `* as React`) first after directives, then a blank line (tests allow leading side-effect imports) |
| `@venizia/prefer-framework-api` (`hooks: true`) | `error` in components and hooks; off in tests; silent in `@venizia/ardor-react` |
| `typescript/naming-convention` | Base rules plus PascalCase `function` components in `.jsx`/`.tsx` |
| `tsconfig.react.json` | Adds `jsx: "react-jsx"` |

Nothing from the base preset is relaxed (floating promises, `void`, use-before-define, and shadowing still fail). Soften a rule per app in `lint.toml`:

```toml
[lint.rules]
"typescript/no-floating-promises" = "warn"
```

- Name components before wrapping (`react/display-name` is on): `const PanelView = ...; export const Panel = memo(PanelView);`.
- Six `jsx-a11y` rules need human judgment (`click-events-have-key-events`, `no-static-element-interactions`, `no-noninteractive-element-interactions`, `label-has-associated-control`, `heading-has-content`, `anchor-is-valid`). `react/no-deprecated` is omitted (no native oxlint port).
- Exclude generated/vendored paths in `ignorePatterns` of `lint.toml` ([Leave a folder or a file out](./lint#leave-a-folder-or-a-file-out)) and `fmt.toml`.
