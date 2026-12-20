---
title: API Reference
description: Complete reference documentation for the IGNIS framework
---

# API Reference

Complete reference documentation for the IGNIS framework. Find API docs, type definitions, and usage examples for every class, component, and utility in the framework.

<div class="guide-cards">

<a href="./base/" class="guide-card highlight">
<h3>Base Abstractions</h3>
<p>Application, Controller, Service, Repository, Model</p>
</a>

<a href="/ignis/extensions/components/" class="guide-card">
<h3>Components</h3>
<p>Auth, Mail, Socket.IO, API Reference, Health Check</p>
</a>

<a href="/ignis/extensions/helpers/" class="guide-card">
<h3>Helpers</h3>
<p>Logger, Redis, Queue, Storage, Cron, Crypto</p>
</a>

<a href="./api/" class="guide-card">
<h3>Exports by package</h3>
<p>Every export of every package: kind, TSDoc, declaration</p>
</a>

<a href="./utilities/" class="guide-card">
<h3>Utilities</h3>
<p>Duration, Parser, Echo, Toggle, Execution, Retry, Timing, Modular, Request, Schema, JSX, Statuses</p>
</a>

<a href="./configuration/" class="guide-card">
<h3>Configuration</h3>
<p>Environment variables and settings</p>
</a>

</div>

## Find What You Need

<div class="roadmap">

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">1</span>
<h4>Building an API</h4>
</div>
<p><a href="./base/application">Application</a> → <a href="./base/controllers">Controllers</a> → <a href="./base/services">Services</a> → <a href="./base/repositories/">Repositories</a></p>
<span class="stage-desc">Request handling, business logic, and data access</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">2</span>
<h4>Data Layer</h4>
</div>
<p><a href="./base/models">Models</a> → <a href="./base/datasources">DataSources</a> → <a href="./base/filter-system/">Filtering</a> → <a href="./base/repositories/relations">Relations</a></p>
<span class="stage-desc">Entities, database connections, and query building</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">3</span>
<h4>Adding Features</h4>
</div>
<p><a href="/ignis/extensions/components/authentication/">Auth</a> → <a href="/ignis/extensions/components/socket-io/">Real-time</a> → <a href="/ignis/extensions/components/mail/">Email</a> → <a href="/ignis/extensions/components/api-reference">API Reference</a></p>
<span class="stage-desc">Pre-built components for common features</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">4</span>
<h4>Infrastructure</h4>
</div>
<p><a href="/ignis/extensions/helpers/logger/">Logging</a> → <a href="/ignis/extensions/helpers/redis/">Caching</a> → <a href="/ignis/extensions/helpers/queue/">Queues</a> → <a href="/ignis/extensions/helpers/cron/">Scheduling</a></p>
<span class="stage-desc">Background jobs, caching, and observability</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">5</span>
<h4>Advanced Patterns</h4>
</div>
<p><a href="./base/dependency-injection">Dependency Injection</a> → <a href="./base/providers">Custom Providers</a> → <a href="./base/middlewares">Middlewares</a> → <a href="./base/components">Components</a></p>
<span class="stage-desc">Advanced architecture patterns and customization</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">6</span>
<h4>Production Ready</h4>
</div>
<p><a href="./base/middlewares">Error Handling</a> → <a href="/ignis/extensions/components/health-check">Health Checks</a> → <a href="./configuration/environment-variables">Configuration</a> → <a href="./base/bootstrapping">Auto-Discovery</a></p>
<span class="stage-desc">Production deployment, monitoring, and reliability</span>
</div>

<div class="roadmap-stage">
<div class="stage-header">
<span class="stage-num">7</span>
<h4>Testing & Quality</h4>
</div>
<p><a href="./base/repositories/advanced">Advanced Repositories</a> → <a href="./quick-reference">Quick Reference</a></p>
<span class="stage-desc">Cheat sheets, advanced queries, and quality checks</span>
</div>

</div>

> [!TIP] Looking for tutorials?
> Check out the [Getting Started Guide](/guides/) for step-by-step tutorials and the [Core Concepts](/guides/core-concepts/application/) for architectural explanations.

## Quick Examples

Define a REST controller:

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import { BaseRESTController, controller, get, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UserRoutes = {
  GET_BY_ID: {
    path: '/{id}',
    method: 'get',
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({
      schema: z.object({ id: z.string() }),
    }),
  } satisfies IAuthRouteConfig,
};

@controller({ path: '/users' })
class UserController extends BaseRESTController {
  constructor() {
    super({ scope: UserController.name });
  }

  override binding() {}

  @get({ configs: UserRoutes.GET_BY_ID })
  getUser(context: TContextOf<typeof UserRoutes.GET_BY_ID>) {
    const { id } = context.req.valid('param');

    return context.json({ id }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Query with a repository:

```typescript
const users = await userRepository.find({
  filter: {
    where: { isActive: true },
    order: ['createdAt DESC'],
    limit: 10,
  },
});
```

Schedule a job:

```typescript
import { CronHelper } from '@venizia/ignis-helpers/cron';

CronHelper.newInstance({
  cronTime: '0 * * * *',
  onTick: async () => {
    await cleanupExpiredSessions();
  },
}).start();
```

## Common Imports

```typescript
// Core framework (includes the IGNIS DI Container)
import {
  BaseApplication,
  BaseRESTController,
  BaseGRPCController,
  BaseService,
  Container,
  controller,
  get,
  post,
  put,
  del,
  rpc,
  unary,
  serverStream,
  inject,
} from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

// Helpers
import {
  LoggerFactory,
  RedisSingleHelper,
  SequentialQueueHelper,
} from '@venizia/ignis-helpers';
```

> [!WARNING] Import `Container` from `@venizia/ignis`
> Always import `Container` from `@venizia/ignis` (or `@venizia/ignis-kernel`), not `@venizia/ignis-inversion`. The IGNIS `Container` subclass binds `MetadataRegistry.getInstance()`, so metadata written by `@inject`, `@service`, and `@controller` is read back correctly.

## See Also

- [Getting Started](/guides/) - New to IGNIS? Start here.
- [Core Concepts](/guides/core-concepts/application/) - Deep dive into architecture.
- [Best Practices](/best-practices/) - Production patterns.
- [Changelogs](/changelogs/) - Version history.
