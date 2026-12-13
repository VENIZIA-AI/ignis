---
title: Scenarios
description: One page for each task a backend developer does with IGNIS
---

# Scenarios

One page for each task: what to do, in order, what you should see, and the common errors.

| Task | Page |
|---|---|
| Start a new service | [5-Minute Quickstart](../get-started/5-minute-quickstart.md) |
| Add a stored resource (model, repository, controller) | [Add a CRUD Resource](./add-a-crud-resource.md) |
| Change the database schema | [Change the Schema and Ship a Migration](./change-the-schema.md) |
| Require sign-in | [Require Sign-In on Your Routes](./require-sign-in.md) |
| Allow actions by role or permission | [Authorization](../../extensions/components/authorization/index.md) |
| Run work in the background | [Run Background Work](./run-background-work.md) |
| Call another service | [Call Another Service Over HTTP](./call-another-service.md) |
| Test your service | [Testing](../tutorials/testing.md) |
| Read configuration and secrets | [Environment](../../extensions/helpers/env/index.md), [Secrets and Vault](../core-concepts/secrets-vault.md) |
| Upload and serve files | [Static Asset](../../extensions/components/static-asset/index.md) |
| Go to production | [Get Ready for Production](./get-ready-for-production.md) |
| Upgrade IGNIS | [Upgrade IGNIS With the Migration Blocks](./upgrade-ignis.md) |

## Move a preset app to 0.5.0

Until 0.5.0 is the stable release, a new preset app has 0.4.8. Pages that say "IGNIS 0.5.0" need this first.

1. In the root `package.json` catalog, set `@venizia/ignis`, `@venizia/ignis-boot` and `@venizia/ignis-helpers` to `next`, and `hono` to `^5.0.1` (IGNIS 0.5.0 needs Hono 5).
2. If the app already uses `@venizia/ignis-connectors`, set it to `next` too. Add it later as `bun add @venizia/ignis-connectors@next`.
3. Install from scratch, so only one copy of each framework package stays:

```bash
rm -rf node_modules services/*/node_modules bun.lock
bun install
```
