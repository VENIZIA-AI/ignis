# Async Style

Have you ever stepped through a debugger where three `await` calls hid inside one function call and a `.catch(() => null)` quietly swallowed the failure? Keeping every asynchronous step on its own line turns tangled control flow into a straight sequence you can read and step through.

## Stand-Alone `await`

`@venizia/no-inline-await` requires `await` to be a whole statement or the whole initializer of a `const`/`let` declaration - never inside a call argument, member read, assignment, or test assertion. Tests follow this rule too.

```typescript
// Avoid
expect(await load()).toBe(1);
const name = (await load()).name;
send({ body: await build(), signature: await sign() });

// Good
const loaded = await load();
expect(loaded).toBe(1);

const { name } = await load();

const body = await build();
const signature = await sign({ body });
send({ body, signature });
```

For conditional awaits, declare a variable first and assign inside the branch:

```typescript
let value = fallback;

if (isCached) {
  const cached = await readCache();
  value = cached;
}
```

## Declare the Instance, Then `await`

`@venizia/no-await-new-chain` bans calling a method on a fresh `new` instance inside `await`. Declare the instance or builder first, then `await` on the next line (`await new Promise(...)` and `await new X().prop` are allowed).

```typescript
// Avoid
const text = await new Response(body).text();
const token = await new SignJWT(claims).setIssuer(issuer).sign(key);

// Good
const response = new Response(body);
const text = await response.text();

const jwt = new SignJWT(claims).setIssuer(issuer);
const token = await jwt.sign(key);
```

## Return the Promise

`@venizia/no-return-await` requires `return load()`, never `return await load()`. Inside `try`, `catch`, or `finally`, assign the awaited value on its own line first so `catch` sees rejections:

```typescript
try {
  const loaded = await load();

  return loaded;
} catch (error) {
  return recover({ error });
}
```

## Await or Chain, Never Both

`@venizia/no-await-promise-chain` forbids mixing `await` with `.then`, `.catch`, or `.finally` on the same expression (unawaited chains and `await Promise.all(...)` are allowed):

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers/core';

const logger = LoggerFactory.getLogger(['UserLoader']);

// Avoid
const fallbackUser = await findUser({ id }).catch(() => {
  return null;
});
const legacyNames = await loadUsers().then((list) => {
  return list.map((entry) => {
    return entry.name;
  });
});

// Good
let user: IUser | null;

try {
  const found = await findUser({ id });
  user = found;
} catch (error) {
  logger.error('findUser failed | id: %s | error: %s', id, error);
  user = null;
}

const users = await loadUsers();
const names = users.map((entry) => {
  return entry.name;
});
```

The rule is syntax-based, so `?.then(`, `['then'](`, and thenable query builders count. Its fixer rewrites one safe shape (`const x = await f().catch(() => <constant>)`) into `let x; try { ... } catch { x = ...; }`. That `try` also catches synchronous throws from `f()`, and `@venizia/no-silent-catch` then flags the catch so you add logging.

## Never Swallow an Error

`@venizia/no-silent-catch` flags empty, comment-only, or constant-returning `catch` blocks and `.catch` handlers (unlike `no-empty`, which ignores comments and `.catch(() => null)`). It never auto-fixes. Log, wrap, or rethrow every error, or suppress an intentional silence with `// eslint-disable-next-line @venizia/no-silent-catch -- <reason>`.

## Parallel Work and `Execution`

Default to `async`/`await` so throws before the first `await` reject consistently:

- **Independent calls together (`@venizia/prefer-promise-all`):** Consecutive independent awaited declarations use `Promise.all`. Off in tests; never auto-fixes; skips `using` declarations and calls sharing a transaction or connection (`tx`, `trx`, `transaction`, `conn`, `connection`).
- **Use `Execution` (`@venizia/ignis-helpers/core`):**
  - `Execution.sleep({ duration })` for delays (`@venizia/prefer-execution-sleep`).
  - `Execution.withTimeout({ call, timeout })` for deadlines (`@venizia/prefer-framework-api` flags `Promise.race` with `setTimeout`); clears its timer on every path and rejects with status `504`.
  - `Execution.withLimit({ tasks, limit })` for bounded concurrency.
  - `Execution.fireAndForget({ scope, execution, logger })` for background work so rejections log under `scope`.

## Hooks

Never use `async` or `await` inside a `use...` hook callback (`@venizia/no-async-hook-callback`): an `async` effect returns a `Promise` instead of a cleanup function. Keep multi-step `async` work outside the hook, invoke it with `.then`/`.catch`, pass an `AbortController` signal, guard state updates with `!controller.signal.aborted`, and abort on cleanup:

```tsx
const loadProfile = async (opts: { id: string; signal: AbortSignal }): Promise<IProfile> => {
  const { id, signal } = opts;
  const user = await fetchUser({ id, signal });
  const team = await fetchTeam({ teamId: user.teamId, signal });

  return { user, team };
};

useEffect(() => {
  const controller = new AbortController();

  loadProfile({ id, signal: controller.signal })
    .then((profile) => {
      if (!controller.signal.aborted) {
        setProfile(profile);
      }
    })
    .catch((error: unknown) => {
      if (!controller.signal.aborted) {
        report({ error });
      }
    });

  return () => {
    controller.abort();
  };
}, [id]);
```

`@venizia/effect-cleanup-consistency` requires `useEffect`, `useLayoutEffect`, and `useInsertionEffect` callbacks to return a cleanup function on every path (return `() => {}` on early exits) or on none.

## Enabling the Rules

All six async rules are active in `BaseLintConfig.create()`; React projects use `ReactLintConfig.create()` to add `@venizia/no-async-hook-callback` and `@venizia/effect-cleanup-consistency`:

```ts
// .configs/linters/oxlint.config.ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

Point `.configs/linters/lint.toml` at `config = ".configs/linters/oxlint.config.ts"`, then run `bun lint --fix` to apply the safe auto-fixes.

## See Also

- [Tooling](./tooling) - Lint and formatter setup
- [Control Flow & Organization](./control-flow) - Logging and error handling
- [Execution Context](../../guides/core-concepts/execution) - `Execution.run` and request frames
