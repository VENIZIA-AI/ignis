<h1 align="center"><a href="https://ignis.venizia.ai"><img src="../../docs/wiki/content/public/readme/example-5-mins-qs.webp" alt="5-minute quickstart - One controller, one route and generated API docs."></a></h1>

The IGNIS hello world: one controller, one route and generated API docs.

## Run it

```bash
bun install && make build     # once, from the repository root; needs Node.js too
cd examples/5-mins-qs
bun run server:dev
```

The app listens on `http://localhost:3000` (set `PORT` to change it).

## What it shows

- `src/hello.controller.ts` is the controller from the
  [5-Minute Quickstart](../../docs/wiki/content/guides/get-started/5-minute-quickstart.md) page, word
  for word. The page and the `vulcan project init` preset keep it under `src/controllers/`; here it
  sits in `src/`.
- `src/application.ts` and `src/index.ts` belong to this example and differ from the preset's.
- `artifacts: AutoArtifacts` finds `HelloController`, so nothing registers it by hand.

## Endpoints

Every route sits under `/api`.

| Method | Path | Does |
|---|---|---|
| `GET` | `/hello` | Answers `{"message":"Hello from IGNIS!"}` |
| `GET` | `/doc/explorer` | The interactive API reference |

## Test it

```bash
bun test
```

The smoke test runs `src/index.ts` as the page tells you to, on a free port, and calls both
endpoints.

## Next

- Add a database: [`pglite-quickstart`](../pglite-quickstart) - CRUD and a relation with no
  database server.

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
