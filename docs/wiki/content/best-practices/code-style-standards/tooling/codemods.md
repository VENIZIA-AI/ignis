# The `devz codemod` commands

Every codemod below is a dry run unless you pass `--write`, and `--check` exits 1 while it still has work to do. `devz codemod --list` prints the name of every codemod, one per line, and nothing else; a tool that checks a migration's `codemod:` names reads it.

**`devz codemod drop-redundant-casts [paths...] [--write [--all] \| --check]`**

- Removes the `as X` casts the compiler no longer needs: a removal is kept only if the package still typechecks, checked in batches.
- `--write` needs a path or `--all` (the whole tree). `--check` exits 1 while a removable cast remains.
- `--project <tsconfig>` picks the tsconfig; `--include-tests` also tries test files.
- It never touches `as const`, `as unknown`, `x as unknown as T` or a cast of an `any` expression.
- [Details](/changelogs/2026-10-26-devz-codemod)

**`devz codemod const-classes [paths...] [--write [--all] \| --check]`**

- Turns a string-literal union in an exported type alias, or in a property of an exported interface or object type, into a const class (it extends `ConstClass`) plus `TConstValue<typeof X>`, the shape the `@venizia/const-class-values` rule asks for. It also moves an existing class with a `SCHEME_SET` and a plain `isValid` onto `ConstClass` and rewrites `X.SCHEME_SET.has(v)` to `X.isValid(v)` and `[...X.SCHEME_SET]` to `X.values()`; any other use of `SCHEME_SET` on a moved class is listed for you to change.
- It writes no comment of its own above the class.
- `--import-from <module>` names where `TConstValue` is imported from (default `@venizia/ignis-helpers/common`). `--include-tests` also converts test files, which are skipped by default.
- It proposes the class and member names and prints them; `--emit-map` writes them to a file you edit, `--map` applies your names.
- `--write` needs a path or `--all` (the whole tree). The values stay the same, so no call site changes.
- A union in a parameter, a return type or a generic is reported and left untouched.
- [Details](/changelogs/2026-10-26-devz-codemod)

**`devz codemod namespace-functions [paths...] [--write \| --check] [--reverse]`**

- Moves calls of an IGNIS function that now lives in a class to the class form with one options object: `oldName(a, b)` becomes `ClassName.method({ first: a, second: b })`.
- A function that already took one options object keeps its arguments and only the callee changes.
- It follows named, aliased and namespace imports of the modules its table lists, adds the class to the import and drops the old name once nothing else uses it. The old names are removed from the packages, so run it once after you upgrade.
- It also moves `ApplicationLogger` to `LoggerFactory.getLogger([scope])`: `.get('scope')`, `.get(NAME)` and `.get({ scope })`, with the import fixed.
- `--write` refuses a file with local changes. `--check` exits 1 while a call can be rewritten or is left untouched.
- A spread argument, a wrong argument count, the old name used as a value, a re-export or a name collision is reported with its file and line.
- `--reverse` applies the table backward for a downgrade: `ClassName.method({ first: a })` becomes `oldName(a)` and the import follows. A call that is not one object literal of the entry's keys is reported and left, and the `ApplicationLogger` rule is not reversed.

**`devz codemod connector-imports [paths...] [--write \| --check] [--reverse]`**

- Moves the removed connector sub-path imports of `@venizia/ignis` (`/postgres`, `/postgres/*`, `/relational`, `/sqlite`, `/sqlite/libsql`, `/search`, `/search/controllers`, `/meilisearch`, `/typesense`, `/typesense/controllers`) to the same names under `@venizia/ignis-connectors`.
- It rewrites the specifier of an import, an export from, a dynamic `import()`, a `require()`, an `import()` type and a `mock.module()` call, and names each `package.json` that does not list `@venizia/ignis-connectors`.
- `--write` refuses a file with local changes. `--check` exits 1 while a file would change.
- `--reverse` moves the specifiers back to `@venizia/ignis/<sub-path>` for a downgrade.

**`devz codemod execution-class [paths...] [--write [--all] \| --check] [--reverse]`**

- `PromiseUtility` is `Execution`; `executeWithLimit` is `withLimit` and `voidExecution` is `fireAndForget`.
- Reads files as `class-renames` does. A method taken apart from the class is left for the typecheck.

**`devz codemod execution-scope --map <file.json> [paths...] [--write [--all] \| --check] [--rewrite-nested]`**

- An application's own scope helpers, named in the map, become `Execution.run`. A helper from a package needs `"from"` in its entry; without it only your application's modules are read. A system call gets a `TODO: reason` string for you to write.
- Lists every call it cannot read, every system call inside a scoped one (rewritten only with `--rewrite-nested`), and event handlers and consumers as `review`.
- No `--reverse`.

**`devz codemod async-context [paths...] [--write [--all] \| --check]`**

- Removes `asyncContext: { enable }` and the comment above it from an application config (an object with another config key, under `config`, or typed `...ApplicationConfig`).
- Lists, and leaves to you, any other `asyncContext` property, an override of `getDefaultAsyncContextEnabled` and a read of `configs.asyncContext`. `--check` exits 1 while one remains. There is no `--reverse`: a downgrade restores the files from git.

**`devz codemod class-renames [paths...] [--write [--all] \| --check] [--reverse]`**

- Renames the exports IGNIS renamed: `trackableHeaders`, `countableHeaders` and `defaultRequestHeaders` to `TrackableHeadersSchema`, `CountableHeadersSchema` and `DefaultRequestHeadersSchema`, `TErrorResponse` to `TErrorOutput` (`@venizia/ignis-kernel`); `vaultAuthSchema` to `VaultAuthSchema`, `ISecretsRegistration` to `TSecretRegistration` (`@venizia/ignis-helpers`); `IRelationalDataSourceOpening` to `TRelationalDataSourceOpening` (`@venizia/ignis-connectors`); `RetryHelper` and `RetryUtility` (`@venizia/ignis-helpers`) to `Retry`, with `executeWithRetry`, `executeWithRetryUntil`, `computeBackoffDelayMs` and `isRetryTimeoutError` renamed `run`, `until`, `delayOf` and `isTimeout`, and `CredentialHelper` to `CredentialHash`; `RejectionHelper` and `SpawnHelper` (`@venizia/dev-configs/testing`) to `Rejection` and `Spawn`.
- It renames the name in the import (or re-export) from the owning package and every use of it in the file. An aliased import (`Old as Alias`) keeps its alias; a namespace import's member (`ns.Old`) is renamed too. It does not read `import('pkg').Old` or a `.js` file.
- `--write` refuses a file with local changes and needs a path or `--all`. `--check` exits 1 while a file would change. `--reverse` renames back for a downgrade to 0.5.0. Run it while 0.5.1 is still installed, then pin 0.5.0; it leaves the names 0.5.0 introduced (`TrackableHeadersSchema`, `CountableHeadersSchema`, `DefaultRequestHeadersSchema`, `TErrorOutput`, `TWebSocketServerOptions`).
- A file that already imports the new name has the old import merged into it. A file that declares the old name again as a type is listed and left.
- One table, `ClassRenameTable` in `cli/codemod/class-renames.ts`: a later rename adds a row.

**`devz codemod public-names [paths...] [--write [--all] \| --check]`**

- Renames `ValueOf` and `ValueOrPromise` to `TValueOf` and `TValueOrPromise`, `TConstructor` to `TClass` and `TAbstractConstructor` to `TAbstractClass`, where they are imported from `@venizia/ignis-inversion`, `@venizia/ignis-helpers` or `@venizia/ignis`. An aliased import keeps its alias.
- Moves each call of a former guard function to the static method of its class, such as `isPromiseLike(value)` to `Execution.isPromiseLike(value)`, and fixes the import.
- Lists, and leaves to you, a guard used as a value, a re-export or a type-only import of a guard, a type whose name is declared again in the same file, and an `import x = require('...')` of a `.cts` file that reaches an old name through `x`.
- It does not read `.js` files or `import('pkg').Name`, and does not follow a name through a barrel of your own. Run your typecheck afterwards.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a line is left to you. There is no `--reverse`.

**`devz codemod quantity-options [paths...] [--write [--all] \| --check]`**

- Moves the duration and size options of IGNIS from the old shape to `{ value, unit }`. It asks the TypeScript checker, so it touches only a property whose type is an IGNIS option, and it needs the 0.5.1 packages installed.
- A key the IGNIS types still declare as `?: never` (`timeoutMs`, `maxBytes`, `ms`, `scheduleMs`, `cacheTTLSeconds`...) moves to its new name and its value is wrapped in the unit the old name had: `{ timeoutMs: 5000 }` becomes `{ timeout: { value: 5000, unit: DurationUnits.MILLISECOND } }`. Any expression of type `number` is wrapped; one that can be `undefined` is listed.
- A key that kept its name and now takes an object (`shutdownTimeout`, `idleTimeout`, `maxSize`...) wraps a number literal in the unit that key had. A key whose unit differed between options (`expiresIn`, `ttl`, `interval`, `duration`, `cacheTTL`) is never guessed: it is listed, unless the type still carries one retired key (`seconds?: never`, `ms?: never`), which gives the unit. A negative number is listed too: it used to mean no limit and is an error now.
- Imports `DurationUnits` and `SizeUnits` from `@venizia/ignis-helpers/common` when the file lacks them.
- Lists, with the line, a number that is not a literal at a key that kept its name, a function value (`getDelayMs`, `readRetryAfterMs`) and a key the table has no row for. It does not read what a callback receives (`elapsedMs`), a property assigned later or a positional argument. Run your typecheck afterwards.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a line is left to you. There is no `--reverse`.

**`devz codemod typed-route-context [paths...] [--write [--all] \| --check]`**

- Writes a route config declared as `IAuthRouteConfig` with `satisfies`, so it keeps its schemas: `const A: IAuthRouteConfig = {...}` becomes `const A = {...} satisfies IAuthRouteConfig`. It covers `Record`, `Omit` and `Readonly` of it, a type alias of those in the same file, a `readonly` class property and `as IAuthRouteConfig` on an object literal.
- Then, in the same run, types the route handlers from those configs with `TContextOf`. See [typed route handlers](/references/base/controllers).
- Lists as `left`, with the reason, and keeps: `let`, `var`, a property that is not `readonly`, no initializer, a value that is no object literal, a destructuring pattern, an optional property, an assertion to another type, a type written as `import('...').IAuthRouteConfig`, a declaration the lint rule is turned off on, a binding that is written to later, a `Record` indexed with a key that is not a literal (without `noImplicitAny`, also with one it does not hold), and a config whose rewrite adds a type error. An empty `{}` filled later is not listed.
- A type error the rewrite adds is traced to its config through what the failing statement reads, a member such as `ALL.A` and what a function declaration returns included. Where that leads to several configs, the codemod writes the others at once, then those by halves. Where it leads to none, it writes the configs away from the failing file and its imports at once, then those near it by halves. It keeps what passes. Of two configs that only fail together, one is left.
- Each typecheck round prints a `proving` line. After 40 rounds the configs not tried are counted on one `not tried` line with their files. To try them, run with `--write`, then `git add` or commit the files (a file with local changes is refused), then run the codemod again.
- It typechecks only the projects (`tsconfig.json`) of the files it reads, and a package that imports a rewritten config through its build output is read as it was last built. Rebuild, then typecheck the packages that import it. A `Readonly<...>` type is checked by `satisfies` but no longer makes the value read-only.
- The summary counts the exported configs it rewrites: typecheck their importers outside the run.
- The run takes a few times as long as your typecheck, and each extra round adds about one typecheck of the projects that read a config. Nothing is remembered between runs, so every run, `--check` too, proves the left configs again.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a config is not tried; a config left as it is does not fail it. There is no `--reverse`.
- Unlike `public-names` above, a left config does not fail `--check`: some are kept on purpose, such as one built at run time or one whose reader depends on the annotation, so such a check could never pass. The lint rule `@venizia/typed-route-context` reports the left configs it can see.

**`devz codemod env-get [paths...] [--write [--all] \| --check]`**

- Rewrites the type arguments of `applicationEnvironment.get()` and `AppEnvs.get()` for the release where `get()` reads strings: `get<string>(key)` becomes `get(key)`, and `get<R, B>(key, { transform })` becomes `get<R>(key, { transform })`.
- Any other type argument (`get<number>(key)`) was a cast the new `get()` refuses: it is listed as `manual` with its file and line and left alone. Use a `transform`.
- `--write` needs a path, or `--all` for the whole tree, and refuses a file with local changes. `--check` exits 1 while a call would change or is manual. There is no `--reverse`: a downgrade restores the files from git.
- `--numbers` also rewrites the number reads: `get<number>(key)` becomes `get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue })` when the default is a number literal. Every other read gets an `orElse` too, which answers `undefined` for a missing value and throws `result.error` for a bad one. The old call returned the environment string typed as a number; the rewrite converts it, so an unset or bad value now differs. Every rewrite is listed as `numbers`.

**`devz codemod lint-scripts [paths...] [--write [--all] \| --check]`**

Per `package.json`:

- **Rewrites** a script that ends in `devz lint` (`lint`) or `devz lint --fix` (`lint:fix`) to `bun --config=<lint.toml> lint --no-script`; what stands before `devz lint` stays. `lint` also gets `--max-warnings=0`, as `devz lint` failed on a warning; `lint:fix` gets `--fix`.
- **Adds** a `fmt` script when there is none, using the package's `.configs/formatters/fmt.toml` or the nearest one above it.
- **Writes** `.configs/linters/lint.toml` when it is missing, pointing at `.configs/linters/oxlint.config.ts`, and that three-line file too when it is missing (the preset its old `.configs/lints` files used). A file that exists is never touched.
- **Only lists** every other script that holds `devz lint`, a package whose old lint files held more than the plain preset, and a package with no `fmt.toml` above it (create the file, then run it again).
- A `package.json` merged in after a run needs a second run. `node_modules` is skipped. There is no `--reverse`.

**`devz codemod zod-schema-names [paths...] [--write [--all] \| --check] [--ignore <name>]`**

- Fixes the two naming checks of `@venizia/zod-schema-convention`: a schema const becomes PascalCase ending in `Schema` (`userSchema` to `UserSchema`, `lateOrderSchema2` to `LateOrder2Schema`), and a type inferred from `XSchema` becomes `TX`, or `TXInput` for an input type next to an output type. When something else holds `TX`, it becomes `XType` (`XInputType`), which the rule accepts too. Of two types of one schema that want one name, the one declared first takes it and the other is listed. It runs the rule itself to find them. Pass the rule's `ignore` names with `--ignore`.
- Renames every reference with TypeScript's language service, in the whole git repository, whatever paths you give; the paths choose the declarations. Test files are rewritten too, although they declare nothing it renames.
- A shorthand property keeps its key (`{ user }` becomes `{ user: UserSchema }`), an export alias keeps its public name, and comments and strings are not edited (a `{@link}` follows the name). A const and a type that share one name become two: each use takes its side, and an import or export takes what it needs.
- Lists with a reason, and leaves alone:
  - a name nothing can be derived from (`schema`), and a type of a schema whose name holds no word (`schema2`): name the schema first;
  - a new name that is already visible where the old one is used;
  - a place that reads the name by a string;
  - an exported value whose module is read as a value (`Object.keys(namespace)`, `export * as`, a passed-on `import()`, `require`), since export names are keys there. A type is no key, so it is renamed;
  - an exported name that a JavaScript or template file imports, or that is imported through a specifier that resolves to no source file, such as a sibling package read from its `dist`;
  - an exported name of a package others can install (not `"private": true`, with `exports`, `main`, `module`, `types` or `typings`);
  - a rename after which the project would have a new type error.
- It cannot see a name built at run time, such as `import.meta.glob`, or code outside the repository. It leaves the rule's other checks (strict objects, `z.any`, `z.coerce`, `.passthrough`) and deprecated zod APIs to you.
- `--write` needs a path, or `--all`, and refuses a whole rename that reaches a file with local changes. A name it would never rename is listed with its own reason instead. There is no `--reverse`.
- `--check` exits 1 while a file would change, and also while a name is listed: pass a listed name you keep to `--ignore` (and to the rule's `ignore`) to get exit 0.
- It does not read your lint config: pass the rule's `ignore` names with `--ignore`. A schema declared in a test file is neither renamed nor listed, also with `ignoreTests: false`.

**`devz codemod async-style [paths...] [--write [--all] | --check]`**

- Applies the fixers of four house rules: `@venizia/no-inline-await`, `@venizia/no-return-await`, `@venizia/no-await-new-chain` and `@venizia/no-await-promise-chain`. It changes only what the fixers can change safely, and lists the rest with its file, line and rule.
- `--write` needs a path or `--all`. It needs `eslint` and `typescript-eslint`. The rules are in [async style](../async-style).

**`devz codemod any-aliases [paths...] [--strict] [--write [--all] | --check]`**

- Replaces the `AnyType` and `AnyObject` aliases that the helpers and inversion releases deleted: `AnyType` becomes `any`, `AnyObject` becomes `Record<string | symbol | number, any>`. It reads imports from `@venizia/ignis`, `@venizia/ignis-helpers`, `@venizia/ignis-inversion`, `@venizia/ardor` and `@venizia/ardor-kernel`, under any local name, and drops an import left empty.
- `--strict` writes `unknown` and `Record<string, unknown>` instead, for code that wants to stop using `any`. It surfaces errors `any` hid, and acts only on the alias names, so run it instead of the default run, one path at a time. There is no `--reverse`: a downgrade restores the files from git.

**`devz codemod binding-keys [paths...] [--write [--all] | --check] [--import-from <module>]`**

- Rewrites a raw binding key (`{ key: 'services.Mailer' }`, `{ key: { namespace, key } }`, a template literal) to a key made by `BindingKey.build`, in `bind`, `get`, `@inject` and `BindingKey.build({ key })` itself. The key string never changes.
- `--import-from` names the module the `BindingKey` import comes from. There is no `--reverse`.

**`devz codemod function-to-arrow [paths...] [--write [--all] | --check | --dry-run]`**

- Rewrites a `function` declaration as `const name = (...) => {...};`, keeping `export`, `async`, type parameters, the return type and comments. `--dry-run` is the default.
- It lists and leaves a declaration used before it is declared, an overload, a generator, one that reads `this`, `arguments` or `new.target`, `export default`, one used with `new`, an assertion signature and a merged declaration. A function another module calls while an import cycle is still loading is not detected: run your tests.
