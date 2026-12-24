---
title: Testing Your IGNIS Application
description: Verify that an IGNIS application boots offline, test routes in-process with getRootRouter().request(), and frame tests without BaseApplication.
difficulty: beginner
---

# Testing Your IGNIS Application

How do you catch a missing `@service()` binding or duplicate route in CI before a deploy crashes at startup? Think of `ApplicationBootAssertion` as a pre-flight electrical check: it powers up your DI container, components, and routes without opening a database pool or binding a network port.

IGNIS runs on Bun (`>=1.5`) and uses `bun:test` (with `--preload @venizia/dev-configs/testing/tmpdir-preload` in `package.json`). Place topic test suites under `src/__tests__/<topic>/` using `test()`, and keep the generated boot check at `src/boot.test.ts`. Any TypeScript test runner works with the same `getRootRouter().request()` pattern.

## Prove the Application Boots

A controller that injects an unregistered service passes isolated unit tests and then crashes on startup. `ApplicationBootAssertion.assert` runs your application's boot sequence in a test and rejects with the exact boot error. Apps created from the `ignis` preset include `src/boot.test.ts`; add the same file to an existing app:

```typescript
// src/boot.test.ts
import { application } from '#src/application';
import { ApplicationBootAssertion } from '@venizia/ignis/testing';
import { describe, expect, test } from 'bun:test';

describe('boot', () => {
  test('boots and mounts its routes', async () => {
    const booted = await ApplicationBootAssertion.assert({ application });

    // getRootRouter() has no path.base prefix: start() mounts it under /api.
    const response = await booted.getRootRouter().request('/hello');

    expect(response.status).toBe(200);
  });
});
```

`ApplicationBootAssertion.assert` runs `init()` and `initialize()`, never `start()` - no socket opens and no post-start hook runs. Datasources are bound and resolved, but their `configure()` is skipped unless listed in `keepDataSources`, so no database connection opens. Every other boot step and every component runs as in production.

`setupMiddlewares()` does not run because it is start-time user code that may open external connections. The framework middleware stack (CORS, body limit, request id) runs during `initialize()`, so invalid `configs.middlewares` values still fail the probe.

### Options

| Option | Default | Meaning |
|---|---|---|
| `keepDataSources` | `[]` | Datasources (class, class name, or binding key) whose real `configure()` runs. Close kept ones with `await booted.stop()`. |
| `skipComponents` | `[]` | Components whose `configure()` (and `binding()`) is skipped. Anything a skipped component would have registered stays unbound. |
| `skipSteps` | `['hydrateSecrets', 'wireSecretRotatables']` | Boot steps to skip. Passing an array replaces the default; an unknown step name rejects before boot. |
| `verifyBindings` | `true` | Resolves every service and repository after boot via [`BindingVerifier.assertResolve`](/extensions/helpers/inversion/reference#verifying-a-container). Overrides `configs.bootChecks.binding.doVerify`. |
| `skipBindings` | `[]` | Services or repositories (class, class name, or binding key) left out of binding verification. A name matching nothing rejects. |
| `allowNoControllers` | `false` | When `false`, booting with zero registered controllers fails (catches an empty artifact index). |
| `routes` | `true` | Fails if two routes declare the same HTTP method and path. IGNIS boot itself does not detect duplicate routes. |

### Behavior to keep in mind

- **Components run for real.** A component that connects to Redis, Kafka, or S3 during `binding()` runs unless named in `skipComponents` (then list services depending on it in `skipBindings`). When boot fails inside a component, the helper logs a warning naming `skipComponents: ['<ComponentName>']` and rethrows the original error.
- **Pass a factory to boot more than once.** Reusing an application instance rejects, even after a failed first call. Pass `application: () => { return new Application(...); }` when multiple tests boot the app.
- **Process-wide enforcer reset.** The helper resets `AuthorizationEnforcerRegistry` before each boot so repeated boots in one process do not fail with `Enforcer already registered`.

> [!WARNING] Never call ApplicationBootAssertion.assert in a live server process
> Resetting `AuthorizationEnforcerRegistry` clears enforcers and authorize options for every application in the same process, causing live requests to fall back to the no-enforcer default. Run boot assertions only in test processes.

- **What it catches vs. skips.** It catches missing injections, broken component wiring, duplicate routes, zero controllers, and unsupported model `access` scopes (`validateScopeFilterSupport`). It does not check database credentials, migrations, `start()`, or custom connections opened during boot. `printStartUpInfo`, `validateEnvs`, and `registerDefaultMiddlewares` still run, so tests must supply required environment variables.

## Tests That Do Not Boot an Application

A repository unit test or a bare Hono app boots no `BaseApplication`, so it has no execution runner or request frame. Call `ExecutionTestHarness.install()` (for example in a test preload) and `ExecutionTestHarness.mount({ app })` on a Hono app **before** adding routes - routes added earlier receive no frame:

```typescript
// src/__tests__/execution/bare-app.test.ts
import { ExecutionTestHarness } from '@venizia/ignis/testing';
import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';

describe('bare hono app', () => {
  test('runs requests inside an execution frame', async () => {
    const app = ExecutionTestHarness.mount({ app: new Hono() });
    app.get('/ping', (context) => {
      return context.json({ ok: true });
    });

    const response = await app.request('/ping');
    expect(response.status).toBe(200);
  });
});
```

See [Execution frames](/guides/core-concepts/execution#tests-that-do-not-boot-an-application) for full repository and scope examples. Note that the bare `/ping` route above omits `authenticate`, so it is public - mount `authenticate()` middleware before any protected bare Hono route.

## Integration tests with `getRootRouter().request()`

`BaseApplication` has no `request()` method, and `getServer()` carries no routes until `start()` mounts the root router under `path.base`. Use `getRootRouter().request()` to invoke controllers in-process without network overhead - pass controller paths **without** the `/api` prefix (use `/todos`, not `/api/todos`).

Build a dedicated test instance on `port: 0` (ephemeral port), call `init()` before `start()`, clean up only the records your test created, and stop the app in `afterAll`:

```typescript
// src/__tests__/todos/todo-api.test.ts
import { Application } from '#src/application';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { HTTP } from '@venizia/ignis-helpers';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

describe('Todo API', () => {
  const testApp = new Application({
    scope: 'TestApp',
    config: {
      host: '127.0.0.1',
      port: 0,
      path: { base: '/api', isStrict: true },
      artifacts: AutoArtifacts,
    },
  });
  const createdIds: string[] = [];

  beforeAll(async () => {
    // init() binds CoreBindings.APPLICATION_INSTANCE before start() resolves components.
    testApp.init();
    await testApp.start();
  });

  afterAll(async () => {
    for (const id of createdIds) {
      await testApp.getRootRouter().request(`/todos/${id}`, { method: 'DELETE' });
    }

    await testApp.stop();
  });

  test('creates and lists a todo', async () => {
    const createRes = await testApp.getRootRouter().request('/todos', {
      method: 'POST',
      headers: { [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_JSON },
      body: JSON.stringify({ title: 'Write boot test' }),
    });

    expect(createRes.status).toBe(201);
    const created: { data: { id: string; title: string } } = await createRes.json();
    createdIds.push(created.data.id);
    expect(created.data.title).toBe('Write boot test');

    // CRUDControllerFactory GET / wraps rows in { count, data } unless x-request-count: false.
    const listRes = await testApp.getRootRouter().request('/todos');
    expect(listRes.status).toBe(200);
    const listed: { data: Array<{ id: string }> } = await listRes.json();
    expect(
      listed.data.some((row) => {
        return row.id === created.data.id;
      }),
    ).toBe(true);
  });
});
```

Over real HTTP (for example, spawning `bun run src/index.ts` in a smoke test against a running port), include `path.base` (`/api/todos`).

## Next steps

- [Testing Strategies](/best-practices/testing-strategies) - unit, repository, and integration test patterns
- [Execution Frames](../core-concepts/execution) - scoped context in tests and background tasks
- [Building a CRUD API](./building-a-crud-api) - build the Todo API tested above
