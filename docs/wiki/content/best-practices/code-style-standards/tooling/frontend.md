# A browser or React frontend

The presets so far target a backend. Code that runs in a browser swaps them for the browser tier, and a React app for the React tier, which builds on the browser one:

| Setting | Backend | Browser | React |
|---|---|---|---|
| Preset in `oxlint.config.ts` | `BaseLintConfig` | `BrowserLintConfig` | `ReactLintConfig` |
| `tsconfig.json` extends | `tsconfig.common.json` | `tsconfig.browser.json` | `tsconfig.react.json` |

A React app's `oxlint.config.ts` looks like this. The React, hooks and accessibility rules run natively, so there is no plugin to install:

```ts
// .configs/linters/oxlint.config.ts
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
```

The browser tier adds one rule to the backend preset:

| Adds | Setting |
|---|---|
| `no-restricted-properties` | bans `crypto.randomUUID`, which is `undefined` on a plain-http origin or in a WebView |
| `tsconfig.browser.json` | `moduleResolution: bundler`, the `DOM` lib, `types: []` so no Bun types reach `dist` |

The React tier adds these on top of the browser tier:

| Adds | Setting |
|---|---|
| React correctness (`jsx-key`, `no-children-prop`, ... - 13 rules) and `jsx-a11y` (15 rules) | `error`, `.jsx`/`.tsx` |
| `@venizia/no-leaked-render` | `error`; `{count && <X />}` draws `0`, write `count ? <X /> : null` |
| `react/rules-of-hooks`, `react/exhaustive-deps` | `error`, every source file |
| `typescript/consistent-type-imports` | `['error', { prefer: 'type-imports' }]` |
| `typescript/naming-convention` | the base rule, plus PascalCase functions (`function App()`) on `.jsx`/`.tsx` |
| `tsconfig.react.json` | `jsx: react-jsx` |

Frontend code is held to the backend's standard: nothing in the base is relaxed, so a floating promise, a `void`, a use before declaration or a shadowed name fails the lint. An app that wants less sets the rule in `lint.toml`:

```toml
[lint.rules]
"typescript/no-floating-promises" = "warn"
```

A component is named before it is wrapped: `react/display-name` is on, so write `const PanelView = ...; export const Panel = memo(PanelView);`.

Generated or vendored paths go in `ignorePatterns` of `lint.toml` (see [Leave a folder or a file out](./lint#leave-a-folder-or-a-file-out)) and, for the format, of `fmt.toml`.

The full tables are in the [package README](https://github.com/VENIZIA-AI/ignis/blob/main/packages/dev-configs/README.md).
