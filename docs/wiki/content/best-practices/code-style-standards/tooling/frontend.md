# A browser or React frontend

The default lint and TypeScript presets target backend code. Browser code extends them with the browser tier, and a React app with the React tier, which builds on the browser one:

| Setting | Backend | Browser | React |
|---|---|---|---|
| Preset in `oxlint.config.ts` | `BaseLintConfig` | `BrowserLintConfig` | `ReactLintConfig` |
| `tsconfig.json` extends | `tsconfig.common.json` | `tsconfig.browser.json` | `tsconfig.react.json` |

A React app's `oxlint.config.ts` is three lines. The React, hooks and accessibility rules run natively, so there is no plugin to install:

```ts
// .configs/linters/oxlint.config.ts
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
```

## The browser tier

The browser tier adds one lint rule and a browser tsconfig to the backend preset:

| Adds | Setting |
|---|---|
| `no-restricted-properties` | bans `crypto.randomUUID`, which is `undefined` on a plain-http origin or in a WebView |
| `tsconfig.browser.json` | `moduleResolution: bundler`, the `DOM` and `DOM.Iterable` libs, `types: []` so no Bun types reach `dist`, `verbatimModuleSyntax: true` |

## The React tier

The React tier adds these on top of the browser tier:

| Adds | Setting |
|---|---|
| React correctness (`jsx-key`, `no-children-prop`, ...: 13 rules) and `jsx-a11y` (15 rules) | `error`, `.jsx` and `.tsx` files |
| `@venizia/no-leaked-render` | `error`, fixed by `--fix`; `{count && <X />}` draws `0`, write `count ? <X /> : null` |
| `react/rules-of-hooks`, `react/exhaustive-deps` | `error`, every source file |
| `@venizia/no-async-hook-callback` | `error`, every source file; a hook callback is plain Promise style: no `async` function and no `await` inside a `use...` call |
| `@venizia/effect-cleanup-consistency` | `error`, every source file; the callback of `useEffect`, `useLayoutEffect` and `useInsertionEffect` returns a cleanup on every path or on none |
| `@venizia/prefer-framework-api` with the browser rows on | `error` inside a component or a hook; off in tests; silent in `@venizia/ardor-react` itself |
| `typescript/naming-convention` | the base rule, plus PascalCase functions (`function App()`) in `.jsx` and `.tsx` files |
| `tsconfig.react.json` | `jsx: react-jsx` |

Frontend code is held to the backend's standard: nothing in the base is relaxed, so a floating promise, a `void`, a use before declaration or a shadowed name fails the lint. An app that wants less sets the rule in `lint.toml`:

```toml
[lint.rules]
"typescript/no-floating-promises" = "warn"
```

A component is named before it is wrapped: `react/display-name` is on, so write `const PanelView = ...; export const Panel = memo(PanelView);`.

Generated or vendored paths go in `ignorePatterns` of `lint.toml` (see [Leave a folder or a file out](./lint#leave-a-folder-or-a-file-out)) and, for the format, of `fmt.toml`.

Six of the accessibility rules need a person to decide, because no fix is always right: `click-events-have-key-events`, `no-static-element-interactions`, `no-noninteractive-element-interactions`, `label-has-associated-control`, `heading-has-content` and `anchor-is-valid`. `react/no-deprecated` is left out: oxlint has no port of it.
