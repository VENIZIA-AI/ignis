---
type: Architecture
title: Relational connector
description: The engine-neutral SQL tier under relational/core, the two ports a datasource supplies, and what stays Postgres-only.
resource: packages/connectors/src/relational
tags: [architecture, connectors, drizzle, postgres, sqlite, relational]
---

<!-- okf:generated:contents start -->
**Contents**

- [The split](#the-split)
- [Folder layers](#folder-layers)
- [The two ports](#the-two-ports)
- [The seven-verb executor](#the-seven-verb-executor)
- [`TTableSchemaWithId`: `PgTable` widened to `Table`](#ttableschemawithid-pgtable-widened-to-table)
- [`buildBeginStatement` is abstract](#buildbeginstatement-is-abstract)
- [The transaction handle is a shared state machine](#the-transaction-handle-is-a-shared-state-machine)
- [`runInTransaction` - join or own, never both](#runintransaction---join-or-own-never-both)
- [Relation building crosses the kernel boundary through a registry](#relation-building-crosses-the-kernel-boundary-through-a-registry)
- [Rotation drains by capability, not by class](#rotation-drains-by-capability-not-by-class)
- [What stays Postgres-only](#what-stays-postgres-only)
- [`UpdateBuilder` is reachable two ways - use the dialect](#updatebuilder-is-reachable-two-ways---use-the-dialect)
- [Historical names off `@venizia/ignis-connectors/postgres`](#historical-names-off-veniziaignis-connectorspostgres)
- [The tier is falsified by one suite, run twice](#the-tier-is-falsified-by-one-suite-run-twice)
- [Upsert: one statement, the key read from the table](#upsert-one-statement-the-key-read-from-the-table)
- [`findEvery` yields pages, keyed by `id`, through `find`](#findevery-yields-pages-keyed-by-id-through-find)
- [Related](#related)
<!-- okf:generated:contents end -->

`relational/core` is the engine-neutral SQL tier: datasource root, driver contract, entity
base and the five-class repository chain, all free of `drizzle-orm/pg-core`. `relational/postgres`
is the first branch built on it - it supplies the two ports the neutral tier declares abstract, plus
everything that is genuinely Postgres SQL. `relational/sqlite` is the second, and it touches no part
of the neutral tier - see [SQLite connector](/architecture/sqlite-connector.md).

Every path below is relative to `packages/connectors/src/`. The engine branches sit **inside**
`relational/`, beside the neutral `core/` - they are not siblings of `relational/`. A family is
therefore one directory holding `core/` plus one subdirectory per adapter, and `search/` has the
same shape.

## The split

```
AbstractRelationalDataSource   relational/core/datasources/abstract.ts   (client/driver/connector lifecycle; a raw-SQL engine extends it)
└── BaseRelationalDataSource   relational/core/datasources/base.ts       (dialect + executor abstract, schema discovery, transaction skeleton; BEGIN text abstract)
    ├── AbstractPostgresDataSource   relational/postgres/datasources/abstract.ts   (supplies PostgresQueryDialect + PostgresQueryExecutor)
    │   └── BasePostgresDataSource   relational/postgres/datasources/base.ts       (supplies "BEGIN TRANSACTION ISOLATION LEVEL ...")
    └── AbstractSqliteDataSource     relational/sqlite/datasources/abstract.ts     (supplies SqliteQueryDialect + SqliteQueryExecutor)
        └── BaseSqliteDataSource     relational/sqlite/datasources/base.ts         (supplies "BEGIN IMMEDIATE")

RelationalBaseRepository       relational/core/repositories/base.ts
└── ReadableRelationalRepository
    └── PersistableRelationalRepository
        └── DefaultRelationalRepository
            └── SoftDeletableRelationalRepository
```

Every class is **declared** under a distinct name. The Postgres branch declares
`AbstractPostgresDataSource` and `BasePostgresDataSource`; only the neutral tier declares
`AbstractRelationalDataSource` and `BaseRelationalDataSource`. Two classes never share a declaration
name across the two barrels.

The `*RelationalDataSource` spellings are served **only** from `@venizia/ignis-connectors/relational`:
`relational/postgres/datasources/index.ts` deliberately declines to alias them, so no datasource
name resolves to two different classes across sibling sub-paths. The root of `@venizia/ignis` comes
from an alias barrel of its own - `packages/core-server/src/connectors/index.ts` - and that barrel
re-exports `./postgres` alone, so reach the neutral tier through the `@venizia/ignis-connectors/relational`
sub-path, never through the root.

The repository chain forks the same way: `RelationalBaseRepository` and its four subclasses are
declared only in `relational/core`, and `relational/postgres/repositories/*.ts` declares
five thin subclasses of them (`PostgresBaseRepository`, `ReadableRepository`, `PersistableRepository`,
`DefaultCRUDRepository`, `SoftDeletableRepository`). Those subclasses add no behavior - their only
job is to rebind `ExtraOptions` to `IDatabaseExtraOptions` and `TDataSource` to `IPostgresDataSource`
so a single-argument subclass keeps a `PgDatabase` connector with no cast. The neutral tier names no
Postgres type at all. `relational/sqlite/repositories/*.ts` is the same five under SQLite names
(`SqliteBaseRepository`, `ReadableSqliteRepository`, `PersistableSqliteRepository`,
`DefaultSqliteRepository`, `SoftDeletableSqliteRepository`), rebinding `ISqliteExtraOptions` and
`ISqliteDataSource`.

## Folder layers

`relational/core`, `relational/postgres` and `relational/sqlite` use the same layer folders; an engine has
only the ones it has code for. A layer imports only the layers in its row, type-only imports
included. An engine layer may also import the `core` layer of the same name and the `core` layers in its row.
`core` never imports an engine.

| Layer | May import |
|---|---|
| `models` | no other layer |
| `drivers` | no other layer |
| `migrations` | `models`, `drivers` |
| `scope` | `models` |
| `query` | `models`, `scope`; types from `drivers` |
| `datasources` | `models`, `scope`, `query`, `drivers` |
| `repositories` | `models`, `scope`, `query`, `datasources` |

Each folder's `index.ts` (`core`, `postgres`, `sqlite`) and `postgres/supabase` come after every layer. Two type-only exceptions:

- `repositories` may import types from `drivers`: each engine's extra-options type names its connector
  type, which is declared in `drivers`.
- `postgres/drivers/pglite.ts` re-exports `TPGliteDataSource` from `datasources`. The file is the published
  `./postgres/pglite` entry, which must export that type, and the type is built on the datasource contract.

No check reads the full table. `no-engine-cycle.test.ts` covers only a family's `core` reaching an engine or the
other family, in the built JavaScript, where type imports no longer exist.

## The two ports

A `RelationalBaseRepository` never touches Drizzle directly. It asks its datasource for two ports:

| Port | Obtained via | Answers |
|---|---|---|
| `IRelationalQueryDialect` | `dataSource.getQueryDialect()` | How does a neutral `TFilter`/`TWhere`/update payload become this engine's SQL fragments? |
| `IRelationalQueryExecutor<TConnector>` | `dataSource.getQueryExecutor()` | How do I run those fragments against this engine's Drizzle connector? |

Two ports, not one, because they vary independently. PGlite reuses BOTH unchanged - `PgliteDatabase
extends PgDatabase`, so `PostgresQueryDialect` and `PostgresQueryExecutor` both already work against
it. The SQLite branch keeps most of the dialect (see below) and supplies its own executor, because
`BaseSQLiteDatabase`'s builder chain is a different shape (no `.for(lock)`, a different `.returning()`
gate on `insert`/`update`/`delete`).

Both ports are resolved from the datasource, never constructed inside a repository - the same
pattern `getSchema()` and `getConnector()` already use, so a repository's behaviour follows whichever
datasource it is bound to.

## The seven-verb executor

`IRelationalQueryExecutor` is every Drizzle call the repository tier used to make, now behind one
interface. `PostgresQueryExecutor` is the only place in `relational/postgres` that calls a Drizzle
query builder - `FilterBuilder` composes SQL fragments, `PostgresQueryExecutor` is what hands them to
`.from()`/`.where()`/`.returning()`.

| Verb | Replaces | Drizzle chain it now owns |
|---|---|---|
| `select` | `readable.ts`'s `findWithCoreAPI` | `.select(columns?).from(table).$dynamic()` + `.where`/`.orderBy`/`.limit`/`.offset`/`.for(lock)` |
| `count` | `readable.ts`'s `count` | `connector.$count(table, where)` |
| `findMany` | `readable.ts`'s `findWithQueryAPI` | `connector.query[entityName].findMany(queryOptions)` |
| `findFirst` | `readable.ts`'s `findOne` (relational branch) | `connector.query[entityName].findFirst(queryOptions)`, `limit` stripped (the config type forbids it) |
| `insert` | `persistable.ts`'s `_create` and `_upsert` | `.insert(table).values(data)`, with `onConflict` `.onConflictDoUpdate({ target, targetWhere, set, setWhere })`, then `.returning()` or the driver's affected-row count |
| `update` | `persistable.ts`'s `_update` | `.update(table).set(data).where(where)`, same two branches |
| `remove` | `persistable.ts`'s `_delete` | `.delete(table).where(where)`, same two branches |

Every write verb returns `IWriteResult<R>` (`{ count, rows }`) instead of the raw driver result.
`count` is authoritative in both branches: with `shouldReturn: true` it is `rows.length`; with it
`false` the executor reads the driver's own affected-row field - a single `Array<R>` cannot express
the second mode, which is why writes never return one. Every driver spells that field differently:
`pg` says `rowCount`, postgres-js says `count`, PGlite says `affectedRows`, libsql says
`rowsAffected`. An unrecognized result throws with the observed keys rather than reporting zero.

## `TTableSchemaWithId`: `PgTable` widened to `Table`

```typescript
export type TTableSchemaWithId<TC extends TableConfig = TableConfig> = Table<TC> & {
  id: TIdColumn;
};
```

`PgTable` and `SQLiteTable` both extend Drizzle's root `Table` and both carry `$inferSelect` /
`$inferInsert` - `Table` is the real shared bound the repository tier needs, not a workaround.
`TIdColumn` follows the same move: `AnyColumn<{ data: IdType }>` is drizzle's dialect-free twin of
`AnyPgColumn<{ data: IdType }>`, a rename, not a widening. Pinned by
`__tests__/relational/entity/neutral-table-types.test.ts`: it asserts a `sqliteTable` satisfies
the bound and fails if it is narrowed back to `PgTable`.

## `buildBeginStatement` is abstract

BEGIN syntax is not portable: Postgres interpolates an isolation level
(`BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED`), SQLite has no isolation levels and instead
picks a locking mode (`BEGIN DEFERRED`/`IMMEDIATE`/`EXCLUSIVE`). The neutral
`BaseRelationalDataSource.beginTransaction()` owns everything ELSE about a transaction - acquiring a
dedicated connection, running whatever statement `buildBeginStatement()` returns, building the
`commit`/`rollback` closures with their discard-on-failure semantics - but the BEGIN text itself is
declared `protected abstract`, because neutral code has no portable way to say it. Falsified by
`__tests__/relational/transaction/begin-statement.test.ts`'s `SqliteShapedFixture`: a second
`BaseRelationalDataSource` subclass, no SQLite driver involved, that returns `'BEGIN IMMEDIATE'` and
proves the seam is real rather than Postgres-only in disguise.

The statement reaches `IRelationalConnection.execute()` **verbatim** - `BEGIN ... ISOLATION LEVEL $1`
is not valid SQL, so nothing about it can be parameterized, which makes whatever a branch splices in
raw SQL. The two branches guard that differently. `BaseSqliteDataSource` validates at runtime:
`assertBeginMode()` runs `SqliteBeginModes.isValid` and throws on an unknown mode.
`BasePostgresDataSource` relies on the compile-time `TIsolationLevel` type only - `IsolationLevels.isValid`
exists but has no call site on the BEGIN path, so an untyped JavaScript caller can splice an
arbitrary string into `BEGIN TRANSACTION ISOLATION LEVEL ...`. Both `buildBeginStatement` overrides
live on the `Base*` classes; the `Abstract*` ones supply the dialect and executor instead.

## The transaction handle is a shared state machine

`beginTransaction()` used to build its returned handle's `commit`/`rollback` as a closure over one
acquired connection. `TransactionLifecycle` (`relational/core/datasources/transaction-lifecycle.ts`)
holds that logic now instead, as an abstract class carrying the four end-of-transaction rules: the
state leaves ACTIVE before the `await` (so a commit racing a rollback cannot both pass); ending an
already-ended transaction throws; a rollback after a transaction that ended BY FAILURE is a logged
no-op; a failed end marks the transaction FAILED and rethrows.

Two classes extend it, and neither is exported from a barrel by name:

- `ConnectionTransaction` (`relational/core/datasources/base.ts`, not exported) is the real handle.
  Its `executeEnd` runs the connection's `COMMIT`/`ROLLBACK`; its hooks release the connection on
  success and destroy it on a failed end, and log the failure or the no-op rollback.
- `TransactionDouble` (`connectors/src/testing/transaction-double.ts`, the `/testing` sub-path - see
  [connectors](/packages/connectors.md)) is the test double. Its `executeEnd` counts the call and
  throws an injected `commitError`/`rollbackError` instead of touching a connection.

**Constraint: the two must never drift onto two definitions of "already ended".** A unit test that
stubs `beginTransaction` with the double proves nothing about the real handle if the rules diverge -
that is why the state machine is shared rather than copied per class. One parity suite pins this: the
same 15 cases run against both engines' real handles (PGlite, libsql) and all three doubles
(`__tests__/relational/transaction/parity-suite.ts`).

**`#dataSource`, `#connection` (on `ConnectionTransaction`) and `#state` (on `TransactionLifecycle`)
are ES private fields, not TypeScript-`private` ones.** ES-private fields are invisible to
`JSON.stringify`, `util.inspect`, `Object.keys`, and a spread copy - the same as the pre-lifecycle
closure literal, which held no such references at all. Measured own keys on a Postgres handle today:
`connector`, `commit`, `rollback`, `isolationLevel` - one property short of the old shape's
`connector`, `isActive`, `commit`, `rollback`, because `isActive` is now a prototype getter rather
than an own one. `beginTransaction()`'s return type is unchanged (`IRelationalTransaction<TConnector>`),
so this is invisible to typed callers. Two effects follow: a spread copy (`{ ...transaction }`) no
longer carries `isActive`, so passing one to a repository now throws "Transaction is no longer
active" where it used to work; and reading `isActive` through a `Proxy` or an
`Object.create(transaction)` wrapper now throws a `TypeError` instead - ES private fields are neither
proxyable nor inherited. Nothing in IGNIS or a consumer does either.

## `runInTransaction` - join or own, never both

`RelationalBaseRepository.runInTransaction({ transaction?, transactionOptions?, execute })`
(`relational/core/repositories/base.ts`) replaces the hand-written begin/commit/rollback block a
caller used to write around `beginTransaction()`. Passing a `transaction` JOINS it: `runInTransaction`
never begins, commits, or rolls it back, and `transactionOptions` is ignored (with a debug log line);
an inactive handle throws before `execute` runs. Passing none OWNS one: it begins with
`transactionOptions`, commits after `execute` resolves, and rolls back on failure in its own
try/catch, always rethrowing the ORIGINAL error - a rollback failure is only logged. It is declared
only on `RelationalBaseRepository`, never on `IRelationalDataSource` or any kernel interface: a
repository-level convenience over `beginTransaction()`, not a new capability. `PersistableRelationalRepository.updateEach` is built on it: one `_update` per row inside one join-or-own transaction, so a caller's handle is never committed by it.

**If `execute` ends the owned transaction itself**, `runInTransaction` never ends it a second time.
It tells the outcome apart through `TRANSACTION_STATE_KEY` (`transaction-lifecycle.ts`), a
`Symbol.for('@venizia/ignis-connectors/transaction-state')` well-known symbol read by
`TransactionLifecycle.isCommitted({ transaction })` (same file) - a registry symbol rather than a
class check, so it recognises a handle or double built on `TransactionLifecycle` even when the
repository and the transaction load from different module copies (a `@venizia/ignis/testing` double
from one installed copy with a `@venizia/ignis-connectors` repository from another).
COMMITTED returns `execute`'s result with a `warn` line and no second commit; any other state
(ROLLED_BACK, FAILED, or a transaction not built on `TransactionLifecycle` at all) throws naming that
`execute` ended the transaction before it could be committed, with no rollback attempt. If `execute`
rejects after already ending the transaction, `runInTransaction` rethrows that rejection as-is, with
no rollback attempt either. `execute` must `await` `commit()`/`rollback()`: an unawaited commit call
sets the state to COMMITTED before the COMMIT statement itself has settled, so `runInTransaction`
returns success while that commit can still go on to fail.

## Relation building crosses the kernel boundary through a registry

`ModelRegistry` builds Drizzle relations but must never import Drizzle: one value import
of `RelationsFactory` drags `drizzle-orm` into every graph that uses `@repository`. The seam is
`RelationBuilderRegistry` (`packages/kernel/src/helpers/inversion/common/relation-builder.registry.ts`), a
class with static `set`/`resolve` whose `TRelationBuilder` signature is typed in `unknown`s, so the
kernel names no engine type. `models.relations()` calls `RelationBuilderRegistry.resolve()`,
and the registry has zero `drizzle-orm` imports.

The concrete builder is installed from the **module body** of
`relational/core/datasources/base.ts` - its last line - not from
`relational/core/models/relation-factory.ts`, which it deep-imports rather than reaching
through a barrel. Both choices are about packaging: a `sideEffects: false` bundler drops a module
reached only through an unused `export *` re-export, and
`discoverSchema()` in that same file is the sole production caller of `models.relations()`, so
this is the one module guaranteed to load whenever relations are actually needed.

A model that declares relations with no builder installed makes `models.relations()` throw a
named `getError` rather than emit an empty `with` clause that would surface much later. Falsified by
`__tests__/relational/contracts/relation-builder-wiring.test.ts` and
`packages/core-server/src/__tests__/metadata/registry-imports.test.ts`.

## Rotation drains by capability, not by class

`AbstractRelationalDataSource.onSecretRotated()` soft-evicts three clients - a half-built one when
`configure()` throws, the rebuilt one when the driver fails to wire, and the old one after a
successful swap. All three go through `drainClient()`, which **probes for `end()` and falls back to
`close()`**. The verb is not portable: `pg.Pool` and postgres.js end, PGlite and libsql close.
Testing for a client class instead would name an engine from the neutral tier, and a client that
matches neither verb is logged rather than silently skipped - an undrained PGlite keeps a WASM
instance alive and an undrained libsql keeps a file handle open, so repeated rotations accumulate
live instances. Falsified by `__tests__/relational/datasource/rotation-drain.test.ts`, whose fake
client offers `close()` only.

`close()` does not use `drainClient()` first: it ends the driver, which also frees the PGlite and
libsql slot and clears PGlite's host exit status. `drainClient()` is its fallback for a client no
driver can wrap, and for a driver that has no `end()` - a hand-made one cast past `IRelationalDriver`,
A consumer's `ReportDataSource` shape. Falsified by `__tests__/relational/datasource/datasource-close.test.ts`.

## What stays Postgres-only

| Stays in `relational/postgres` (paths below relative to it) | Why |
|---|---|
| The five model enrichers (`data-type`, `id`, `principal`, `tz`, `user-audit`) | Build columns with pg-core factories (`varchar`, `jsonb`, `timestamp` with timezone) |
| `isoTimestamp`, `PgSequenceOptions` | pg-core column/sequence concepts with no SQLite equivalent |
| `IsolationLevels` (`READ COMMITTED`/`REPEATABLE READ`/`SERIALIZABLE`) | SQLite has no isolation levels - its BEGIN axis is a locking mode, not a level |
| `PostgresQueryOperators` (`query/operators.ts`) | Drizzle root exports (`ilike`, `arrayContains`, `arrayContained`, `arrayOverlaps`) that compile to literal Postgres SQL and fail on SQLite at the database |
| `SqlQueryOperators.common` (`core/query/operators.ts`) | The handlers both SQL engines share (comparisons, null and presence, `in`/`nin`, `between`, `like`, subqueries): `PostgresQueryOperators` and `SqliteQueryOperators` spread it into their `FNS` with their own class name as `scope` (it prefixes the `between` error) and add or replace only what they differ on. Not exported from a barrel |
| `UpdateBuilder.composeJsonSet()` (`query/update.ts`) | Chained `jsonb_set(...)` and `::jsonb` casts. Only that one method: the split, the validation and `toUpdateData` sit in the neutral `RelationalUpdateBuilder` |
| `PostgresFilterBuilder` (`query/filter.ts`) | Binds the neutral `FilterBuilder`'s abstract `operators` to `PostgresQueryOperators.FNS`, and owns the `#>>`/`#>` JSON extractions and the `::numeric` guard cast |

`FilterBuilder` lives in the neutral tier
(`relational/core/query/filter.ts`), not in `relational/postgres`. It has
**zero** `drizzle-orm/pg-core` imports, and filter merging, plain `where`/`orderBy`, column selection
and relation `include` carry no engine-specific SQL. The class is `abstract`, and it emits no
engine-specific SQL at all: `operators`, `buildJsonWhereCondition` and `buildJsonOrderBy` are all
declared `protected abstract`, so a second engine that forgets one gets a compile error rather than
Postgres SQL.

`relational/postgres` declares `PostgresFilterBuilder extends FilterBuilder`, which supplies those
three: `PostgresQueryOperators.FNS`, the `#>>` extraction with its `::numeric` guard cast, and the
`#>` order-by extraction. `PostgresQueryDialect extends PostgresFilterBuilder`.

### Subclassing `FilterBuilder` for a second engine

The seam is three `abstract` members plus seven `protected` ones. `tsc` requires the three; reach for
the rest only when your JSON semantics differ. You inherit the other ~700 lines either way:

| Member | Override to |
|---|---|
| `get operators()` | **Required.** Return your own `TQueryOperatorHandlers` table |
| `buildJsonWhereCondition()` | **Required.** Emit your JSON path syntax, and the cast variant if your extraction is text |
| `buildJsonOrderBy()` | **Required.** Emit your JSON path syntax for one order key |
| `buildJsonOperatorConditions()` | Only if per-operator cast placement differs; it takes both extractions as arguments and names no engine. Both are typed `string \| SQL` - the shipped engines pass `SQL` built from the Drizzle column object, so it renders qualified with the table; a plain `string` is still accepted and wrapped with `sql.raw` once, but renders unqualified. An override still typed `jsonPath: string` compiles (parameters are bivariant): one that only forwards the value keeps working, qualified; one that treats it as text (`sql.raw`, a template string) now receives an `SQL` object and emits `[object Object]`, failing the query - retype it to `string \| SQL` and pass the value through |
| `jsonNeedsNumericCast()` | Only if your extraction is not text-typed; it picks between the two extractions you passed in |
| `validateJsonColumn()` | Only if your JSON column type check differs |
| `buildOperatorConditions()` | Only if `not` needs different composition; it already resolves handlers via `operators` |
| `toBareJsonOperators()` | Never. Call it - it maps a bare JSON operand to the operator object that decides its cast |
| `isOperatorObject()` | Never. Call it - your `buildJsonWhereCondition` needs it to tell an operator object from a bare value |
| `toOperatorObject()` | Never. Call it - `isOperatorObject` that hands the operator object back (`undefined` for a bare value), so the operators need no cast |
| `buildValueCondition()` | Never. Call it - it is the bare-value branch (null, array, equality) of your `buildJsonWhereCondition` |

The last four are call-only, and they are `protected` for that reason: without them a second engine
has to copy the base's own bare-value logic into its JSON override.

Falsified twice. `__tests__/postgres/repositories/dialect-seam.test.ts` builds a
`SqliteShapedDialect extends FilterBuilder` that emits `json_extract(..., '$.tier')` and its own
operator table, with no SQLite driver involved, and asserts `PostgresQueryDialect` still emits
exactly what a bare `PostgresFilterBuilder` does. `__tests__/sqlite/dialect/dialect.test.ts` runs
the shipped `SqliteQueryDialect` through Drizzle's `SQLiteSyncDialect`: `SqliteFilterBuilder`
overrides only `operators`, `jsonNeedsNumericCast`, `buildJsonWhereCondition` and `buildJsonOrderBy`.

### The update builder has the same shape

`RelationalUpdateBuilder` (`relational/core/query/update.ts`) is `abstract` with
**one** abstract member, `composeJsonSet({ target, path, value })`. It owns the plain-versus-JSON
split, the column-not-found throws, `toUpdateData`, and the two path validators - and that last part
is why it is a base rather than a copied skeleton: an engine composing through `sql.raw` is
injectable the moment it forgets `JsonPathUtility.validateJsonPathComponents`.

Each call receives the expression built so far, so two paths on one column nest rather than discard
each other. For a one-level path `UpdateBuilder` returns `jsonb_set(target, '{"a"}', '"v"'::jsonb, true)`.
`create_missing` creates only the LAST key, so a deeper path sets each level from the inside out
onto its parent - a missing parent read as `{}`, a scalar parent leaving the document unchanged -
still in one expression. A scalar root still raises `cannot set path in scalar` on PostgreSQL; SQLite
leaves it unchanged - pinned by the conformance flag `jsonPathRaisesOnScalarRoot`, and the engine
message arrives on the error's `cause`. An array index past the end appends; SQLite appends only at the next free slot and ignores a farther index, pinned by the
conformance flag `jsonPathAppendsPastArrayEnd`. The path and value are RAW - `jsonb_set` takes `text[]` and `jsonb`, and a bound parameter arrives untyped.
`SqliteUpdateBuilder` returns `json_set(target, ?, json(?))` with both BOUND.

Error messages interpolate `this.scope`, the concrete subclass name, so `[UpdateBuilder][transform]`
and `[SqliteUpdateBuilder.transform]` still name the builder that actually ran. Full measurement is
in the SQLite connector research spec, a local planning artifact under `docs/superpowers/`
(gitignored, not published).

## `UpdateBuilder` is reachable two ways - use the dialect

`UpdateBuilder` is exported directly from `relational/postgres/query` AND reachable as
`PostgresQueryDialect.updateBuilder` (both existed before this lift and both stay - this project does
not delete a public export on a hunch). **New code should go through the dialect**:
`dataSource.getQueryDialect().updateBuilder`, or - inside a `RelationalBaseRepository` subclass -
`this.updateBuilder` (kept as a structural `@deprecated` passthrough for source compatibility). The
direct `new UpdateBuilder()` constructor bypasses the datasource's port resolution and only makes
sense for a caller that already knows it is talking to Postgres.

## Historical names off `@venizia/ignis-connectors/postgres`

Two different mechanisms keep the pre-lift names resolving, and the difference matters if you ever
compare classes by identity.

**Postgres subclasses** - a real class, distinct from its neutral parent, verified by a runtime probe
against the built package:

| Name (`@venizia/ignis-connectors/postgres`) | Extends | Declared in |
|---|---|---|
| `PostgresBaseRepository` (abstract) | `RelationalBaseRepository` | `relational/postgres` |
| `ReadableRepository` | `ReadableRelationalRepository` | `relational/postgres` |
| `PersistableRepository` | `PersistableRelationalRepository` | `relational/postgres` |
| `DefaultCRUDRepository` | `DefaultRelationalRepository` | `relational/postgres` |
| `SoftDeletableRepository` | `SoftDeletableRelationalRepository` | `relational/postgres` |

`ReadableRepository === ReadableRelationalRepository` is therefore **false**, and so on down the
chain. `instanceof` still holds - a `SoftDeletableRepository` instance is a
`DefaultRelationalRepository` - and nothing in the framework or in a consumer compares repository classes
by `===`, `instanceof` against the neutral name, or `.constructor ===`. The neutral names are no
longer exported from `@venizia/ignis-connectors/postgres`; import them from `@venizia/ignis-connectors/relational`.

**Alias re-exports** - the SAME class object under a second name:

| Alias (`@venizia/ignis-connectors/postgres`) | Canonical name | Declared in |
|---|---|---|
| `BaseEntity`, `BasePostgresEntity` | `BaseRelationalEntity` | `relational/core` |
| `BaseDataSource` | `BasePostgresDataSource` | `relational/postgres` |

`BaseDataSource` is the only datasource alias on that sub-path. `AbstractRelationalDataSource` and
`BaseRelationalDataSource` are deliberately NOT aliased there - they are served only from
`@venizia/ignis-connectors/relational` - so no datasource name means a different class depending on which of
the two sub-paths you import from.

**Withdrawn - `FilterBuilder`.** A third collision existed and was removed rather than kept.
`relational/postgres` used to re-export its subclass as `FilterBuilder`, so `@venizia/ignis-connectors/postgres`
served the Postgres class while `@venizia/ignis-connectors/relational` served the abstract neutral base under
the identical name. That alias is gone. Verified against the built `dist`:

| Name | `@venizia/ignis` (root) | `@venizia/ignis-connectors/postgres` | `@venizia/ignis-connectors/relational` |
|---|---|---|---|
| `FilterBuilder` | absent | absent | the abstract neutral base |
| `PostgresFilterBuilder` | present | present | absent |

The name disappeared from the root entry as a side effect: the alias barrel behind the root of
`@venizia/ignis` re-exports `./postgres` only, so withdrawing the alias there withdrew it from the
root too. A consumer imports
`FilterBuilder` in zero files, but it was a documented public import - recorded in
[the 2026-08-01 changelog](https://github.com/VENIZIA-AI/ignis/blob/main/docs/wiki/content/changelogs/2026-08-01-relational-connector-lift.md).

`NodePostgresDriver` is unaffected by the lift - it always lived at its own
`@venizia/ignis-connectors/postgres/node-postgres` sub-path (it eagerly imports `pg`, so it stays out of the
root `./postgres` barrel by the same rule every other optional-peer driver follows).

## The tier is falsified by one suite, run twice

`__tests__/relational/conformance/repository-conformance.ts` runs one repository-level
suite against two real in-process databases - PGlite and libsql `:memory:`. Same tests, same
assertions, two engines, no mocks.

Each engine passes a `capabilities` object covering two kinds of difference. A **refusal** -
`rowLocking`, `regexp`, `arrayOperators` - is asserted as a NotSupported throw when `false`. A
**divergence** is worse, because identical caller code succeeds on both engines and answers
differently, so each engine pins the answer it gives:

| Capability | Postgres | SQLite |
|---|---|---|
| `caseInsensitiveLike` | `false` - `like: 'alpha'` misses `Alpha` | `true` - native `LIKE` folds ASCII case, so `like` widens and `nlike` silently drops rows |
| `nullsSortHigh` | `true` - NULL last ascending, first descending | `false` - NULL sorts smaller than every value, so both directions invert |

Skipping a difference would prove nothing, so nothing is skipped. Add a third engine by adding one
harness file.

`__tests__/relational/contracts/no-engine-cycle.test.ts` walks the built `dist/esm` and asserts a family's `core/` reaches **no** engine adapter. A
family is discovered, never named: any directory holding a `core/` subdirectory qualifies, and the
adapters are that `core/`'s siblings. So `relational` and `search` are both walked today, a third
paradigm is guarded the day its directory appears, and the forbidden set is every adapter in *any*
family plus every other family's `core/` - one paradigm reaching another is the same defect as one
engine reaching another. A discovery that found nothing would make every walk pass vacuously, so a
single test pins the expected families and engines by name.

## Upsert: one statement, the key read from the table

`upsert` is `INSERT ... ON CONFLICT (key) [WHERE predicate] DO UPDATE SET ... WHERE setWhere`, the same
shape on Postgres, PGlite and SQLite, so one conformance suite (`conformance/upsert-cases.ts`) runs on both engines.
The key is a handle from `UniqueKeys.of({ table, index })`, read from `getTableConfig` (pg-core or sqlite-core, by
`is(table, PgTable)` / `is(table, SQLiteTable)`) when the entity module loads: indexes, unique constraints and
`.unique()` columns; a missing, non-unique or expression index throws there. Drizzle's table type does not carry its
indexes, so the handle carries the table itself (`IUniqueKey<Schema>.table`): a key of another table is a compile
error even when the column names match. The target columns come from the schema, never a caller string; a partial
index's `where` goes out as `targetWhere`; `ON CONFLICT ON CONSTRAINT` is never used. The SET is
`excluded.<column>` per update column. `$onUpdate` columns are not added by the repository: Drizzle 0.45's
`onConflictDoUpdate` builds its SET with the same `dialect.buildUpdateSet` an `update` uses, which appends every
column with an `onUpdateFn`, so `modifiedAt`/`modifiedBy` move on the update branch only (a test pins it).

## `findEvery` yields pages, keyed by `id`, through `find`

`readable.ts`'s `findEvery` is an `async *` generator that yields one page (`Array<TRow<DataObject, R, F>>`) per
iteration. Each page is one `this.find(...)` with `order: ['id ASC']`, `limit: pageSize` and, from the second page,
`where: { and: [callerWhere, { id: { gt: lastId } }] }`, so an `or` in the caller's `where` cannot widen the window
and the default filter, the row scope, the `limit.max` ceiling and the hidden columns hold on every page by the same
path as a plain read. A page shorter than `pageSize` ends the loop; a full page runs one more `find`, and an empty
page yields nothing. Nothing is read ahead, so a `break` (the generator's `return`) makes no further query.

| Choice | What it is |
|---|---|
| Typing | A public overload carries `AsyncGenerator<Array<TRow<DataObject, R, F>>>`; the implementation signature yields `Array<unknown>`, so no `as` is needed. Inside, `find<Pick<DataObject, 'id'>>` types the rows for the cursor, and the keyset is `Pick<TWhere<DataObject>, 'id'>` (the `whereById` pattern). |
| Key | The `id` column. Refused (400) when it is neither `primary` nor `isUnique` (a composite primary key) or is a hidden property. |
| Refused filter keys | `order`, `limit`, `skip`, `offset`, `include` (400). The overload's filter type omits them; the runtime check is for untyped callers. |
| `fields` | When the selection narrows the row and leaves `id` out, the page reads the selected column names plus `id` as a list, and `id` is dropped from the rows. An object entry that is not a column of the table is not read then. |
| `pageSize` | Integer, default `min(500, ceiling)`, ceiling `min(10_000, limit.max ?? DEFAULT_MAX_LIMIT)`. `find` applies `limit.max` only with a `@repository` binding, so an unbound repository whose model raises `limit.max` above 1000 gets the 400 from `findEvery` at the model's value but a plain `getError` from `find` above 1000. |
| Options | The caller's `options` go to every page with `shouldQueryRange: false` and `retry: undefined`: a page is neither a range nor a retried read. |
| Errors | Thrown on the first `next()`, not at the call. |

Tests: `__tests__/relational/conformance/find-every-conformance.ts`, run on PGlite and libsql by
`pglite-find-every.test.ts` and `libsql-find-every.test.ts`, count the `find` calls each page costs.

## Related

- [SQLite connector](/architecture/sqlite-connector.md)
- [DataSource hierarchy](/architecture/datasource-hierarchy.md)
- [Repository hierarchy](/architecture/repository-hierarchy.md)
- [Filter system](/architecture/filter-system.md)
- [Transactions](/architecture/transactions.md)
