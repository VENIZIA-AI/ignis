# Components

Self-contained feature modules you register on an application with `this.component(SomeComponent)`.

## Built-in components

| Component | What it does | Import from |
|---|---|---|
| [Authentication](./authentication/) | JWT, Basic, JWKS, and service-assertion authentication | `@venizia/ignis` |
| [Authorization](./authorization/) | Enforcer-based RBAC and ABAC policies with Casbin and voters | `@venizia/ignis` |
| [API Reference](./api-reference) | OpenAPI spec generation with Scalar or Swagger UI | `@venizia/ignis` |
| [Health Check](./health-check) | Public liveness (`/health`, `/health/ping`) and gated diagnostics (`/health/stats`) | `@venizia/ignis` |
| [Request Tracker](./request-tracker) | Auto-registered request ID and structured request/timing logging | `@venizia/ignis` |
| [Server Info](./server-info) | Public server clock (`GET /server/info/time`) for client skew detection | `@venizia/ignis` |
| [Mail](./mail/) | Transactional and queued email via Nodemailer, Mailgun, or Amazon SES | `@venizia/ignis/mail` |
| [Socket.IO](./socket-io/) | Real-time Socket.IO server with optional Redis adapter | `@venizia/ignis/socket-io` |
| [Static Asset](./static-asset/) | File upload and download over S3-compatible storage or local disk | `@venizia/ignis/static-asset` |
| [WebSocket](./websocket/) | Native Bun WebSocket server with Redis pub/sub and heartbeat | `@venizia/ignis/websocket` |
| [gRPC](/references/base/grpc-controllers) | ConnectRPC transport supporting Connect, gRPC-Web, and native gRPC | `@venizia/ignis/grpc` |

Mail, Socket.IO, Static Asset, WebSocket, and gRPC live on dedicated subpaths so importing one never pulls another's optional peer dependencies into your bundle.

## See also

- [Components Overview](/guides/core-concepts/components) - How components fit into an application
- [Creating Components](/guides/core-concepts/components-guide) - Building a custom component
- [BaseComponent API](/references/base/components) - Component base class reference
