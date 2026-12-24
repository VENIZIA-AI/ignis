# Extensions

Optional modules you add on top of IGNIS core: components you register once on an application, helpers you inject where you need them, and tooling for querying the docs.

| Section | What lives there |
|---|---|
| [Components](./components/) | Feature modules you register with `this.component(...)` - auth, health checks, mail, real-time, static assets, API docs, and gRPC |
| [Helpers](./helpers/) | Standalone utility classes for Redis, queues, Kafka, storage, secrets, crypto, logging, exact decimals, dates, and networking |
| [Atlas](./atlas/) | The MCP server for searching the IGNIS wiki, changelogs, symbols, and releases |

Extensions that require an optional peer dependency live on dedicated subpaths (for example `@venizia/ignis/mail` or `@venizia/ignis-helpers/kafka`). Import them from their subpath so unused peers never enter your bundle.

## See also

- [Guides](/guides/) - Getting started and core concepts
- [Core API](/references/) - Base abstractions and contracts
