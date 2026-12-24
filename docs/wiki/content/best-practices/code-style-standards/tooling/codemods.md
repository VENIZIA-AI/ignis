# The `devz codemod` commands

`devz codemod` ships in `@venizia/dev-configs` **0.5.1 only**. In 0.5.2, running `devz codemod` prints:

```text
devz codemod: removed in 0.5.2; run the codemods from @venizia/dev-configs 0.5.1.
```

It exits with code `1`. Upgrade from 0.5.0 through 0.5.1, run the codemods you need there, then move to 0.5.2.

```bash
bun run devz codemod --list
bun run devz codemod class-renames src --check
bun run devz codemod class-renames src --write
bun run devz codemod class-renames --help
```

## Shared flags

| Flag | What it does |
|---|---|
| none | Dry run: prints planned changes and skipped items, writes nothing |
| `--write` | Writes changes; requires a path or `--all` and refuses files with unstaged changes |
| `--check` | Dry run that exits `1` when any file would change or any item is left for review |
| `--reverse` | Reverses the mapping (only `namespace-functions`, `connector-imports`, `class-renames`, `execution-class`; others exit `2`) |
| `--help` | Prints usage and per-codemod flags |

Every codemod reports what it cannot rewrite safely (with file and line) and leaves it untouched. Restore non-reversible codemods from git.

## Rule codemods

| Codemod | Changes | Needs |
|---|---|---|
| `async-style` | Fixes `no-inline-await`, `no-return-await`, `no-await-new-chain`, `no-await-promise-chain`; reports `no-silent-catch` | `eslint`, `typescript-eslint` |
| `const-classes` | Converts exported string-literal unions to const classes + `TConstValue`; moves `SCHEME_SET` + `isValid` classes to `ConstClass` | |
| `drop-redundant-casts` | Removes `as X` casts the compiler no longer needs | tsconfig |
| `function-to-arrow` | Rewrites `function` declarations to `const name = (...) => { ... };` | |
| `zod-schema-names` | Renames schemas and inferred types across the repo to match `zod-schema-convention` | git repo, `eslint`, `typescript-eslint` |

Real gotchas:

- **`const-classes`**: use `--emit-map <file>` and `--map <file>` to customize names, `--import-from <module>` for `TConstValue` (default `@venizia/ignis-helpers/common`), and `--include-tests` for tests. Unions in parameters, return types, or generics are left alone.
- **`drop-redundant-casts`**: keeps a removal only if the package still typechecks; skips `as const`, `as unknown`, `x as unknown as T`, and casts of `any`. Flags: `--project <tsconfig>`, `--include-tests`.
- **`function-to-arrow`**: skips declarations used before declaration, overloads, generators, `this`/`arguments`/`new.target`, `export default`, `new` targets, assertion signatures, merged declarations, and names preceded by comments. Run tests for import cycles.
- **`zod-schema-names`**: renames references across the whole git repo regardless of path arguments. Skips ambiguous names, collisions, string lookups, externally exposed exports, and renames that introduce type errors. Pass `--ignore a,b` to match the lint rule.

## Release codemods

| Codemod | Changes | Needs |
|---|---|---|
| `namespace-functions` | Rewrites moved IGNIS functions to `ClassName.method({ first, second })` and `ApplicationLogger.get` to `LoggerFactory.getLogger` | |
| `connector-imports` | Moves connector subpaths from `@venizia/ignis/*` to `@venizia/ignis-connectors/*` | |
| `class-renames` | Renames exported classes (suffixes, acronyms, `RetryHelper` -> `Retry`, `CredentialHelper` -> `CredentialHash`) | |
| `public-names` | Renames public types, guards, and static members; moves members between classes | |
| `execution-class` | `PromiseUtility` -> `Execution`, `executeWithLimit` -> `withLimit`, `voidExecution` -> `fireAndForget` | |
| `execution-scope` | Rewrites custom scope helpers listed in `--map <file.json>` to `Execution.run` | |
| `async-context` | Removes `asyncContext: { enable }` from application configs | |
| `env-get` | `get<string>(key)` -> `get(key)` on `applicationEnvironment` and `AppEnvs` | |
| `any-aliases` | Replaces `AnyType` and `AnyObject` with their underlying types | |
| `binding-keys` | Wraps raw binding keys in `BindingKey.build<T>` | tsconfig, installed deps |
| `quantity-options` | Converts IGNIS duration and size options to `{ value, unit }` | type checker |
| `typed-route-context` | Adds `satisfies IAuthRouteConfig` to route configs and types handlers with `TContextOf` | tsconfig |
| `lint-scripts` | Replaces `devz lint` with `bun lint`/`bun fmt` scripts and writes missing `lint.toml` and `oxlint.config.ts` | |

Real gotchas:

- **`namespace-functions`**: `--reverse` does not undo `ApplicationLogger.get`. Spreads, wrong argument counts, value references, re-exports, and collisions are reported.
- **`connector-imports`** and **`class-renames`**: skip `.js`/`.cjs`/`.mjs` files; edit them manually. `class-renames` also skips `import('pkg').Old`, and `--reverse` writes `RetryUtility` where `RetryHelper` was.
- **`execution-scope`**: marks system calls with `TODO: reason` and rewrites nested system-in-scoped calls only with `--rewrite-nested`. `--check` fails while any line remains.
- **`env-get`**: non-string type arguments (`get<number>(key)`) are reported as `manual`. `--numbers` rewrites them to `Parser.toNumber`, which changes behavior for unset or invalid values.
- **`any-aliases`**: `--strict` writes `unknown` and `Record<string, unknown>` instead of `any` and may surface hidden type errors.
- **`binding-keys`**: run from the project root; `--import-from <module>` overrides where `BindingKey` is imported from.
- **`typed-route-context`**: stops after 40 proving rounds (`not tried`); run `--write`, commit, and rerun. Configs left as-is do not fail `--check`.
- **`lint-scripts`**: never modifies existing `lint.toml` or `oxlint.config.ts` files.

## See also

- [Run the tools with `bun run`](./devz#run-the-tools-with-bun-run)
- [Async style](../async-style)
- [Typed route handlers](/references/base/controllers/key-types#tcontextof)
