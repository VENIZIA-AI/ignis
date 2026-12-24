# Best Practices

Building a reliable IGNIS server comes down to consistent structure, safe defaults, and knowing where the framework already protects you. Use the reading order below to move from architecture to production readiness.

## Reading Order

### 1. Foundation

| Guide | What it covers |
|-------|----------------|
| [Architectural Patterns](./architectural-patterns) | Request layers, dependency injection, components, the 16-step boot sequence, and CRUD controllers |
| [Architecture Decisions](./architecture-decisions) | When to add a service, build a component, write raw SQL, or split a module |
| [Code Style Standards](./code-style-standards/) | Naming, strict typing, route definitions, and `bun lint` / `bun fmt` |

### 2. Data and APIs

| Guide | What it covers |
|-------|----------------|
| [Data Modeling](./data-modeling) | Table definitions with `ModelFactory.defineEntity`, enrichers, relations, hidden fields, and safe migrations |
| [API Usage Examples](./api-usage-examples) | Copy-ready patterns for routes, CRUD controllers, repositories, middleware, services, errors, and transactions |
| [Error Handling](./error-handling) | Catalogued errors, normalized responses, and scoped logging |

### 3. Quality and Debugging

| Guide | What it covers |
|-------|----------------|
| [Testing Strategies](./testing-strategies) | Unit, integration, and end-to-end testing with IGNIS containers |
| [Common Pitfalls](./common-pitfalls) | Frequent mistakes in registration, injection, transactions, relations, and parsing |
| [Troubleshooting Tips](./troubleshooting-tips) | Fast diagnosis for startup, routing, and query issues |

### 4. Production and Contributing

| Guide | What it covers |
|-------|----------------|
| [Security Guidelines](./security-guidelines) | Authentication, authorization, input validation, secrets, CORS, and filename sanitization with `Multipart.sanitizeFilename()` |
| [Performance Optimization](./performance-optimization) | Column projection, pagination limits, relation depth, pooling, caching, and background workers |
| [Deployment Strategies](./deployment-strategies) | Packaging, containerization, health checks, and CI/CD |
| [Contribution Workflow](./contribution-workflow) | Monorepo build order, Makefile commands, tests, and pull requests |

## Non-Negotiable Defaults

Keep these rules in view across every layer before shipping to production:

- **Protect every non-public route.** Routes without `authenticate` are public, and `authenticate` alone allows any signed-in user to reach every record unless you add `authorize` or row access scopes.
- **Pass `limit` on every `find`.** Without one you get at most 10 rows (or the model's own default), with no sign that the result was cut.
- **Inject by class.** Prefer `@inject({ target: MyService })` over string keys so typos fail at compile time.
- **Throw catalogued errors via `getError()`.** Plain `Error` loses status codes and normalized error codes; log with `this.logger.for('methodName')`.
- **Read secrets through `AppEnvs.getRequired('APP_ENV_...')`.** `AppEnvs` drops any environment variable without the `APP_ENV` prefix unless `APPLICATION_ENV_PREFIX` changes it.

## See Also

- [Getting Started](/guides/) - Step-by-step tutorials for new IGNIS applications
- [Core Concepts](/guides/core-concepts/application/) - Deep dive into the application container and lifecycle
- [API Reference](/references/) - Full reference tables for every module
