---
title: Boot Checks and Resolution Counting
description: Configure bootChecks to verify bindings, block manual registration, forbid overrides, and find unresolved bindings
difficulty: advanced
---

# Boot Checks and Resolution Counting

`bootChecks` enables strict checks during `registerArtifacts()` and at the end of `initialize()`. Resolution counting reports bound services and repositories that nothing resolved.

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

| Option | Type | Default | Meaning |
|---|---|---|---|
| `binding.doVerify` | `boolean` | off (requires `binding`) | Resolves every `services` and `repositories` binding once at `verifyBindings` |
| `binding.allowManual` | `boolean` | allowed (requires `binding`) | When `false`, refuses manual registration inside `preConfigure()` and `postConfigure()` while `configs.artifacts` is set |
| `binding.allowOverride` | `boolean` | `true` | When `false`, refuses collisions on an existing key unless that registration sets `allowOverride: true` |
| `allowDerivedKeyCollision` | `boolean` | `false` | When `true`, downgrades derived `<namespace>.<Class>` collisions to a warning |
| `allowHotReload` | `boolean` | `false` | Allows module re-evaluation to re-register the same class declaration under `allowOverride: false` |

### `binding` checks

`binding` requires all three booleans; omitting `binding` disables verification and leaves manual registration and overrides allowed.

- `doVerify: true`: runs at `BootSteps.VERIFY_BINDINGS` (after `postConfigure()`). Instantiates singletons at boot and throws once listing every failure: `[verifyBindings] <n> binding(s) cannot be resolved | <key>: <message> | ...`.
- `allowManual: false`: refuses `configuration()`, `service()`, `repository()`, `controller()`, `component()`, and `dataSource()` calls inside `preConfigure()` or `postConfigure()` when `configs.artifacts` is set.
- `allowOverride: false`: direct `bind()`, `set()`, and `@provide` calls bypass this check. A class or call site with `allowOverride: true` still overrides.

### `after` errors

`sortConfigurationsTopologically` throws for an unregistered `after` dependency or a dependency cycle.

### `allowHotReload`

When `allowHotReload: true`:

- A class re-declared with the same `name` and identical source text re-registers cleanly on the same key.
- Two different classes ending on the same key throw when at least one pins the key, unless the newcomer is a subclass overriding its parent (a parent arriving after its child leaves the child bound).
- An edited class (same name, changed source text) on a pinned key is refused as a different class.

## Resolution counting

```typescript
await application.initialize();
application.startResolutionCounting();

// Exercise the application

const unused = application.getUnresolvedBindings();
```

| Method | Default | Behavior |
|---|---|---|
| `startResolutionCounting()` | off until called | Clears counts and records every `get()` |
| `stopResolutionCounting()` | - | Stops recording while keeping counts |
| `getResolutionCounts()` | empty map | Returns a copy of binding key to count |
| `getUnresolvedBindings({ tags? })` | `tags: ['services', 'repositories']` | Returns bound keys matching `tags` with no resolution; throws if counting never started |

Call `startResolutionCounting()` **after** `initialize()` when `doVerify: true`; otherwise `verifyBindings` resolves every service and repository and hides unused bindings. A zero count is evidence, not proof that code is dead.
