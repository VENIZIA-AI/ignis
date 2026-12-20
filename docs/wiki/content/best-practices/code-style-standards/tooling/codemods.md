# The `devz codemod` commands

These commands are in `@venizia/dev-configs` 0.5.1 only; 0.5.2 has no codemods, so run them on 0.5.1 before upgrading to 0.5.2.

A codemod rewrites your code for a rule or a release. Run it as `bun run devz codemod <name>` (see [Run the tools with `bun run`](./devz#run-the-tools-with-bun-run)); `bun run devz codemod --list` prints every name, one per line.

```bash
bun run devz codemod class-renames src --check    # exits 1 while a file would change
bun run devz codemod class-renames src --write    # writes the changes
bun run devz codemod class-renames --help         # the flags of this one
```

## Flags every codemod shares

| Flag | What it does |
|---|---|
| none | A dry run: lists what would change and what is left for you, writes nothing |
| `--write` | Writes the changed files. It needs a path or `--all` (the whole tree) and refuses a file with local changes: commit or `git add` it first |
| `--check` | A dry run that exits 1 while a file would change or something is left for you |
| `--reverse` | Only `namespace-functions`, `connector-imports`, `class-renames` and `execution-class`: applies the table backward, for a downgrade |
| `--help` | Prints the usage and the full rules of that codemod |

Every codemod lists what it cannot change safely, with its file and line, and leaves it. A codemod with no `--reverse` has none: restore the files from git. Run `--help` for the flags that only one codemod has.

## Codemods for a rule you adopt

| Codemod | What it changes | Needs |
|---|---|---|
| `async-style` | Applies the fixers of `no-inline-await`, `no-return-await`, `no-await-new-chain` and `no-await-promise-chain`; `no-silent-catch` is reported, never fixed | `eslint` and `typescript-eslint` |
| `const-classes` | Turns a string-literal union in an exported declaration into a const class plus `TConstValue<typeof X>` | |
| `drop-redundant-casts` | Removes the `as X` casts the compiler no longer needs | a tsconfig |
| `function-to-arrow` | Writes a `function` declaration as `const name = (...) => {...};` | |
| `zod-schema-names` | Renames schemas and their inferred types to what `zod-schema-convention` asks | a git repository, `eslint` and `typescript-eslint` |

### Before you run them

- **`async-style`**: the rules are in [async style](../async-style).
- **`const-classes`**: it proposes the class and member names and prints them. `--emit-map <file>` writes them for you to edit and `--map <file>` applies your names. `--import-from <module>` sets where `TConstValue` comes from (default `@venizia/ignis-helpers/common`); `--include-tests` converts test files too. A union in a parameter, a return type or a generic is reported and left. It also moves a class that has a `SCHEME_SET` and a plain `isValid` onto `ConstClass`.
- **`drop-redundant-casts`**: a removal is kept only if the package still typechecks, tried in batches. It never touches `as const`, `as unknown`, `x as unknown as T` or a cast of an `any` expression. `--project <tsconfig>` picks the tsconfig; `--include-tests` also tries test files.
- **`function-to-arrow`**: `--dry-run` is the default. It leaves a declaration used before it is declared, an overload, a generator, one that reads `this`, `arguments` or `new.target`, `export default`, one used with `new`, an assertion signature, a merged declaration and one with a comment before its name. A function another module calls while an import cycle is still loading is not detected: run your tests.
- **`zod-schema-names`**: it renames every reference with TypeScript's language service across the whole git repository, whatever paths you give; the paths choose the declarations. It lists and leaves a name nothing can be derived from (`schema`), a new name already visible where the old one is used, a name read by a string, an exported name that a JavaScript file or a package others can install exposes, and any rename after which the project would have a new type error. `--ignore a,b` names the consts and types you keep (pass the same names to the rule's `ignore`). `--check` also exits 1 while a name is listed.

## Codemods for a release

Run each once after you upgrade; the changelog entry of the release says which.

| Codemod | What it changes | Needs |
|---|---|---|
| `namespace-functions` | `oldName(a, b)` becomes `ClassName.method({ first: a, second: b })` for IGNIS functions that moved into a class; `ApplicationLogger.get('scope')` becomes `LoggerFactory.getLogger(['scope'])` | |
| `connector-imports` | Moves `@venizia/ignis/postgres`, `/postgres/node-postgres`, `/postgres/postgres-js`, `/postgres/pglite`, `/postgres/supabase`, `/relational`, `/sqlite`, `/sqlite/libsql`, `/search`, `/search/controllers`, `/meilisearch`, `/typesense` and `/typesense/controllers` to the same names under `@venizia/ignis-connectors` | |
| `class-renames` | Renames exports IGNIS renamed (the `Utility` and `Helper` suffixes, acronym casing, schemas, `RetryHelper` to `Retry`, `CredentialHelper` to `CredentialHash`) at the import and every use in the file | |
| `public-names` | Renames public types, type guards and static members, and moves members between classes | |
| `execution-class` | `PromiseUtility` becomes `Execution`, `executeWithLimit` becomes `withLimit`, `voidExecution` becomes `fireAndForget` | |
| `execution-scope` | Your own scope helpers, named in a map file, become `Execution.run` | |
| `async-context` | Removes `asyncContext: { enable }` from an application config | |
| `env-get` | `get<string>(key)` becomes `get(key)` on `applicationEnvironment` and `AppEnvs` | |
| `any-aliases` | Replaces `AnyType` and `AnyObject` by what they stood for | |
| `binding-keys` | Wraps a raw binding key in `BindingKey.build<T>` | a tsconfig and installed dependencies |
| `quantity-options` | Moves duration and size options to `{ value, unit }` | the type checker |
| `typed-route-context` | Writes a route config with `satisfies IAuthRouteConfig`, then types the route handlers with `TContextOf` | a tsconfig |
| `lint-scripts` | Rewrites `"lint": "devz lint"` to the `bun lint` and `bun fmt` scripts and writes the missing `lint.toml` and `oxlint.config.ts` | |

A blank cell means the usage of that codemod names no requirement.

### Before you run them

- **`namespace-functions`**: a function that already took one options object keeps its arguments and only the callee changes. It follows named, aliased and namespace imports of the modules its table lists, adds the class to the import and drops the old name once nothing else uses it. The old names are removed from the packages, so run it once. A spread argument, a wrong argument count, the old name used as a value, a re-export or a name collision is reported with its file and line. `--reverse` does not undo the `ApplicationLogger` rule.
- **`connector-imports`**: it reads TypeScript files and rewrites imports, exports, `import()`, `require()`, `require.resolve()`, `import.meta.resolve()`, `declare module` and `mock.module()`. A `.js`, `.cjs` or `.mjs` file is not read: edit it by hand. It names each `package.json` that does not list `@venizia/ignis-connectors`.
- **`class-renames`**: `--reverse` renames back for a downgrade; it writes `RetryUtility` where `RetryHelper` was. It does not read `import('pkg').Old` or a `.js` file.
- **`execution-scope`**: `--map <file.json>` names each helper as `{ "mode": "system" }` or `{ "mode": "scoped", "values": { ... } }`; `"from"` names the package of a helper that is not in your application. A system call gets `TODO: reason (<file>:<method>)` for you to write. Calls it cannot read, system calls inside a scoped one (rewritten only with `--rewrite-nested`) and event handlers and consumers (as `review`) are listed. `--check` also exits 1 while a line is left.
- **`async-context`**: it reads an object with another config key, an object under `config` or `configs`, or one typed `...ApplicationConfigs`. It lists an override of `getDefaultAsyncContextEnabled`, any other `asyncContext` property and a read of `configs.asyncContext`.
- **`env-get`**: another type argument (`get<number>(key)`) was a cast the new `get()` refuses: it is listed as `manual`. `--numbers` rewrites a number read to `get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue })`. The old call returned the environment string typed as a number, so an unset or bad value now behaves differently; every such rewrite is listed as `numbers`.
- **`any-aliases`**: `--strict` writes `unknown` and `Record<string, unknown>` instead of `any`, for code that wants to stop using `any`. It surfaces errors `any` hid and acts only on the alias names, so run it instead of the default run, one path at a time. A re-export, an `import(...).AnyType` and a heritage clause are listed.
- **`binding-keys`**: run it from the project root with the dependencies installed: it reads the nearest `tsconfig.json` and asks the type checker. `container.get({ key: 'services.Mailer' })` becomes `container.get({ key: BindingKey.build<Mailer>({ key: 'services.Mailer' }) })`. A key kept in a constant is built where it is declared. The key string never changes. `--import-from <module>` names where `BindingKey` comes from.
- **`quantity-options`**: it asks the type checker, so it touches only a property whose type is an IGNIS option. It rewrites a key only when its old unit is the same in every IGNIS option (`idleTimeout` and `maxAge` in seconds, other time keys in milliseconds, size keys in bytes).
- **`typed-route-context`**: a config declared `IAuthRouteConfig` (or a `Record`, `Omit` or `Readonly` of it) is rewritten with `satisfies`, and what it cannot prove safe is listed as `left`. It then types handlers in files that import from `@venizia/ignis` or `@venizia/ignis-kernel`. It typechecks only the projects of the files it reads and runs a few times as long as your typecheck, printing a `proving` line each round; after 40 rounds the rest is counted as `not tried`: `--write`, commit, run again. A config left as it is does not fail `--check`. See [typed route handlers](/references/base/controllers/key-types#tcontextof).
- **`lint-scripts`**: a runner before `devz lint` (`bunx`, `bun x`, `node_modules/.bin/`) is dropped. A new `lint.toml` points at `.configs/linters/oxlint.config.ts` and ignores `**/*.d.ts`. A `lint.toml` or `oxlint.config.ts` that exists is never touched; a package whose old lint files held more than the plain preset is listed.
