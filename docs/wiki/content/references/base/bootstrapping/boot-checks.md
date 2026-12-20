---
title: Boot Checks and Resolution Counting
description: Configure bootChecks to verify bindings, block manual registration, forbid overrides, and find unresolved bindings
difficulty: advanced
---

# Boot Checks and Resolution Counting

`bootChecks` enables strict checks during `registerArtifacts` and at the end of `initialize()`. Resolution counting finds bound services and repositories that nothing resolves at runtime.

## `bootChecks`

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
  bootChecks: {
    binding: {
      doVerify: process.env.NODE_ENV !== 'production',
      allowManual: false,
      allowOverride: false,
    },
    allowDerivedKeyCollision: false,
    allowHotReload: false,
  },
};
```

| Option | Default | Meaning |
|---|---|---|
| `binding.doVerify` | off (requires `binding`) | Resolves every `services` and `repositories` binding once at `verifyBindings` |
| `binding.allowManual` | allowed (requires `binding`) | When `false`, refuses manual registration calls inside `preConfigure()` and `postConfigure()` while `configs.artifacts` is set |
| `binding.allowOverride` | `true` | When `false`, refuses any registration whose binding key is already bound unless that registration sets `allowOverride: true` |
| `allowDerivedKeyCollision` | `false` | When `true`, logs a warning instead of throwing when two different classes derive the same binding key from `Class.name` |
| `allowHotReload` | `false` | When `true`, allows module re-evaluation to re-register the same class declaration without failing `allowOverride: false` |

### `binding` checks

`binding` is an object of three required booleans. When `binding` is omitted, nothing is verified, manual registration stays allowed, and overrides stay allowed.

- `doVerify: true`: runs at boot step 15 (`BootSteps.VERIFY_BINDINGS`), after `postConfigure()`. It throws once listing every unresolvable service or repository binding. Because it instantiates singletons at boot, enable it in development and UAT.
- `allowManual: false`: refuses `configuration()`, `service()`, `repository()`, `controller()`, `component()`, and `dataSource()` calls inside `preConfigure()` or `postConfigure()` while `configs.artifacts` is set. Registrations made by `registerArtifacts` and framework steps are not treated as manual.
- `allowOverride: false`: acts like `allowOverride: false` on every artifact registration. A registration that sets `allowOverride: true` on its decorator or call site still overrides. Direct `bind()`, `set()`, and `@provide` calls bypass this check.

Each check throws a message you can search for:

- `doVerify`: `[verifyBindings] <n> binding(s) cannot be resolved | <key>: <message> | ...`, one `<key>: <message>` part per broken binding.
- `allowManual`: `[<caller>] '<Class>' is registered by hand inside <hook>() while 'configs.artifacts' is set and 'bootChecks.binding.allowManual' is false | Move the class into the generated index (or an explicit entry of 'configs.artifacts'), or allow manual registration`
- `allowOverride`: `[<caller>] Binding key already registered: '<key>' | 'bootChecks.binding.allowOverride' is false and this key collides with an existing binding | Use a distinct 'opts.binding' key, or set 'allowOverride: true' on this registration if overriding is intentional`. A registration that sets `allowOverride: false` itself gets `'allowOverride: false' was set and this key collides with an existing binding | ...` after the key instead.

### `after` ordering

`after` on a `@configuration` throws `[sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration` for a class that is not registered, and `[sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B>` for a cycle.

### `allowDerivedKeyCollision`

Two different classes deriving the same `<namespace>.<Class>` key fail `registerArtifacts()` by default (preventing silent shadowing in minified builds). Set `allowDerivedKeyCollision: true` to downgrade that failure to a warning.

### `allowHotReload`

In development setups that re-evaluate modules, a reloaded class looks like a duplicate binding under `allowOverride: false`. With `allowHotReload: true`:

- A class re-declared with the same `name` and identical source text on the same key re-registers cleanly.
- Two different classes ending on the same key throw when at least one pins the key, unless the newcomer is a subclass overriding its parent (a parent arriving after its child leaves the child bound).
- An edited class (same name, changed source text) on a pinned key is refused as a different class.

## Finding a binding nobody resolves

`doVerify` catches dependencies that are injected but missing. To find classes that are bound but never resolved, enable resolution counting after `initialize()`:

```typescript
await application.initialize();
application.startResolutionCounting();

// Run traffic or integration tests that exercise the application

const unused = application.getUnresolvedBindings();
```

| Member | Default | Meaning |
|---|---|---|
| `startResolutionCounting()` | off until called | Clears counts and starts recording every `get()` |
| `stopResolutionCounting()` | - | Stops recording while keeping collected counts |
| `getResolutionCounts()` | empty map | Returns a copy of binding key to resolution count |
| `getUnresolvedBindings({ tags? })` | `tags: ['services', 'repositories']` | Returns bound keys matching `tags` with no recorded resolution. Throws if counting was never started. |

Call `startResolutionCounting()` after `initialize()` when `doVerify: true` is enabled; otherwise `verifyBindings` resolves every service and repository and hides unused bindings.

A zero count is evidence, not proof that code is dead. A binding may be used only in a rare branch or specific deployment mode.
