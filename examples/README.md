<h1 align="center"><a href="https://ignis.venizia.ai"><img src="../docs/wiki/content/public/readme/examples.webp" alt="IGNIS examples - Runnable projects, from one route to a production reference."></a></h1>

Runnable projects for IGNIS. Each folder has its own README.

## Run one

The examples run against the packages of this repository, so build those once first. You need
Bun 1.5 or newer, and Node.js on your `PATH`, because the TypeScript compiler of the build runs on it.
The smallest example needs nothing else:

```bash
bun install && make build     # once, from the repository root
cd examples/5-mins-qs
bun run server:dev            # http://localhost:3000/api/hello
```

An example that needs Docker or a `.env` file says so at the top of its README.

## The examples

| Example | What it shows | Smoke test |
| :--- | :--- | :--- |
| [5-mins-qs](5-mins-qs/) | The hello world: one controller, one route, generated API docs | Its own `bun test` |
| [pglite-quickstart](pglite-quickstart/) | CRUD and a relation on PGlite - PostgreSQL in-process, no database server | Its own `bun test` |
| [sqlite-quickstart](sqlite-quickstart/) | The same CRUD and relation on SQLite through libsql | Its own `bun test` |
| [browser-bff](browser-bff/) | The same controllers answering from PGlite inside a browser Worker, with no server | Its own `bun test` (Bun Worker) |
| [grpc-test](grpc-test/) | gRPC (ConnectRPC) and REST controllers on one application | Its own `bun test` |
| [rpc-api-server](rpc-api-server/) | A REST API with JWT sign-up/sign-in, CRUD behind the token, and server-rendered JSX pages, on PGlite | Its own `bun test` |
| [rpc-client-app](rpc-client-app/) | The React client for `rpc-api-server`, with hooks generated from its OpenAPI document | none - client only |
| [typesense-search](typesense-search/) | A search API on Typesense alone, no PostgreSQL | Local (`docker compose up -d`) |
| [socket-io-test](socket-io-test/) | Socket.IO with Redis-backed rooms behind a mandatory authentication handshake | Local (docker) |
| [websocket-test](websocket-test/) | The same over Bun's native WebSocket, no Socket.IO protocol | Local (docker) |
| [vert](vert/) | The production reference: PostgreSQL CRUD, JWT/JWKS authentication, scoped Casbin authorization, transactions, relations, a generated artifact index | Local (docker) |
| [supabase](supabase/) | The postgres-js driver with Row Level Security driven by the request's user | Local (docker) |

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>IGNIS is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
