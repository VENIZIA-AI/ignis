---
title: 0.5.1
version: 0.5.1
packages: ['@venizia/ignis', '@venizia/ignis-kernel', '@venizia/dev-configs']
summary: "IGNIS 0.5.1 lets a browser app import the kernel base classes without hono or drizzle-orm, types component and datasource options, and adds five lint rows and three lint rules."
highlights:
  - "Kernel subpaths and ArtifactApplication carry no hono or drizzle-orm"
  - "application.component() and application.dataSource() check their options literal"
  - "bootChecks.allowHotReload lets a hot-reloading setup re-register the same declaration"
  - "A when that throws names its class and keeps the cause"
  - "houseConfigs turns on no-call-in-loop-head, max-depth 3 and arrow-body-style"
---
IGNIS 0.5.1 makes the kernel usable from a browser app: the base classes and `ArtifactApplication` come from their own subpaths with no hono, `@hono` or drizzle-orm in the bundle. It also type-checks the options of `application.component()` and `application.dataSource()`, names the class of a `when` that throws, and adds lint rules to `@venizia/dev-configs`. Nothing in this release is breaking.

## Added
- **A browser app imports the kernel base classes from subpaths** `kernel-browser-subpaths` (`@venizia/ignis-kernel`): `@venizia/ignis-kernel/component`, `/provider`, `/service` and `/application` export `BaseComponent`, `BaseProvider`, `BaseService` and `ArtifactApplication` (with its `IArtifactApplicationConfigs` type), with no hono, `@hono` or drizzle-orm in the bundle or the type declarations.
- **ArtifactApplication runs the registration flow without a router** `artifact-application` (`@venizia/ignis-kernel`, `@venizia/ignis`): it runs the registration flow of the six artifact kinds, the configure sweeps and artifact discovery, and `RestApplication` inherits it. A host overrides the protected `getDefaultScope({ namespace })` to choose the default scope of classes that name none (service and repository stay TRANSIENT, the other kinds SINGLETON); `registerArtifact`, `registerDynamicBindings` and `closeDataSources` are protected.
- **bootChecks.allowHotReload for a setup that re-evaluates modules** `boot-allow-hot-reload` (`@venizia/ignis-kernel`): with `allowHotReload: true` (default `false`), re-registering the same declaration no longer reads as a collision, and two different classes on one key still throw when at least one of them pinned it. A subclass pinning its parent's key is the override pattern, and the parent registering again afterwards passes too. A class you edited between two evaluations has new source text, so on a pinned key it is refused as a different class: that is the rule, not a gap.
- **Five forms point to the helper that replaces them** `prefer-framework-api-reuse-rows` (`@venizia/dev-configs`): the rule `@venizia/prefer-framework-api` reports the forms below in a package that depends on `@venizia/ignis*` (not in `@venizia/ignis-helpers`, which writes them). `ignis-filter` cannot import `HTTP`, so it switches `http-status-literal` off for itself. A downstream project that cannot fix them yet switches rows off in its eslint config, after `houseConfigs`: `{ rules: { '@venizia/prefer-framework-api': ['error', { ignore: ['raw-fetch', 'parse-number'] }] } }` (a row id in `ignore` switches that row off).
  - `promise-race-timeout`: `Promise.race([work(), new Promise((_, reject) => setTimeout(reject, ms))])` becomes `Execution.withTimeout({ call: work, timeoutMs: ms })`. A timer built in a variable before the race is not seen.
  - `parse-number`: `parseInt(text)` or `Number.parseInt(text, 10)` becomes `Parser.toInteger({ input: text })`, and `parseFloat(text)` becomes `Parser.toFloat({ input: text })`. A parse with another radix, such as `parseInt(hex, 16)`, passes.
  - `raw-fetch`: `fetch(url)` becomes `NativeFetcher`.
  - `abort-signal-any`: `AbortSignal.any([a, b])` becomes `AbortSignals.any({ signals: [a, b] })`.
  - `http-status-literal`: `{ statusCode: 404 }` and `response.status === 200` become `HTTP.ResultCodes.RS_4.NotFound` and `HTTP.ResultCodes.RS_2.Ok`.
- **houseConfigs turns on three more lint rules** `house-loop-depth-arrow` (`@venizia/dev-configs`): `houseConfigs` and `reactHouseConfigs` set `@venizia/no-call-in-loop-head` (the head of a `for...of` or `for...in` is a name, not a call), ESLint `max-depth` at 3, and ESLint `arrow-body-style` with `always` (an arrow has a block body and an explicit `return`; `eslint --fix` writes it) to `error`. A project that lints with `houseConfigs` gets errors for them after the upgrade; to defer them, add this after `houseConfigs` in your eslint config and remove a line when its code is fixed: `{ rules: { 'max-depth': 'off', 'arrow-body-style': 'off', '@venizia/no-call-in-loop-head': 'off' } }`. `eslint --fix` writes the `arrow-body-style` change; the other two are by hand.

## Changed
- **application.component() and application.dataSource() check their options** `typed-component-options` (`@venizia/ignis-kernel`, `@venizia/ignis`): `application.component()` checks an inline `options` literal against the options the class declares, so a wrong or missing field is an error and a literal holding a class instance of a narrower type compiles. `application.dataSource()` type-checks its options too. The explicit two-type-argument form `dataSource<Base, Options>()` is removed: it never type-checked options (`Options` was read as the datasource settings), so nothing that compiled used it for options. `TMixinOpts` and `TOptionsOf` are exported from the root `@venizia/ignis-kernel` only.

- **A component's binding logs at debug** `component-binding-debug-log` (`@venizia/ignis-kernel`, `@venizia/ignis`): `START | Binding component` and `DONE | Binding component` are logged at `debug`, not `info`, so a browser app no longer prints two lines per component on every load. Raise the log level to see them.

## Fixed
- **A when that throws names its class and keeps the cause** `artifact-when-error` (`@venizia/ignis-kernel`, `@venizia/ignis`): when the `when` condition of an artifact class or of a conditional index entry throws or rejects, boot fails with a message that starts `[ArtifactIndexHelper] the when of` and names the class, and the original error as `cause`, where it failed with the bare error.
