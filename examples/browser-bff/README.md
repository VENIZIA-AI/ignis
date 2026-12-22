<h1 align="center"><a href="https://ignis.venizia.ai"><img src="../../docs/wiki/content/public/readme/example-browser-bff.webp" alt="Browser BFF - The same controllers inside a browser Worker, with no server."></a></h1>

An IGNIS application running inside a browser Worker. The notes and comments controllers from
[`pglite-quickstart`](../pglite-quickstart) answer from PGlite stored in the browser, and no server
runs anywhere - the page reaches them over `postMessage`.

## Run it

```bash
bun install && make build     # once, from the repository root; needs Node.js too
cd examples/browser-bff
bun run server:dev
# open http://localhost:5173, create a note, then reload the page
```

![The page with a form for a new note and a list of two notes](../../docs/wiki/content/public/readme/example-browser-bff-screen.webp)

The note is still there after the reload. The database lives in the origin private file system
(OPFS), under `ignis-browser-bff/`.

## What it shows

| File | What it does |
|---|---|
| `src/worker/models`, `repositories`, `controllers` | The `pglite-quickstart` files, with `@venizia/ignis-kernel` and `@venizia/ignis-connectors` in place of `@venizia/ignis` |
| `src/worker/datasources/pglite.datasource.ts` | Opens PGlite on OPFS and applies the migrations, inlined by `?raw` |
| `src/worker/application.ts` | `WorkerApplication` in place of `BaseApplication` |
| `.configs/builders/vite.config.ts` | Adds `IgnisArtifactsVitePlugin` (from `@venizia/ignis-boot/vite`) to `plugins` for the dev server and to `worker.plugins` for the build; it gives the Worker the list of decorated classes |
| `src/worker/index.ts` | The Worker entry: passes `AutoArtifacts` as `artifacts`, and calls `listen()` in place of `start()` |
| `src/bff.ts` | The page side: a `SharedBFFTransport` that starts the Worker |
| `src/main.tsx` | `BFFFetchBridge.install` routes `fetch('/api/...')` to the Worker, then renders the `ra-core` page, with its data provider bound in a `BrowserContainer` (`src/app/application.ts`) |

The page uses a small `fetch` data provider (`src/app/data-provider.ts`) pointed at `/api`. Nothing in it knows
a Worker answers. The page shows notes only; comments are reachable through the API below.

## Endpoints

The Worker answers these under `/api`. Health and the OpenAPI document are server components, so the
Worker has neither.

| Method | Path | Does |
|---|---|---|
| `GET` | `/notes`, `/comments` | List rows; takes a `filter` query |
| `GET` | `/notes/count?where={...}` | Count rows matching `where` (required; `{}` counts all) |
| `GET` | `/notes/find-one` | First row matching `filter` |
| `GET` | `/notes/{id}` | One row |
| `POST` | `/notes`, `/comments` | Create a row |
| `PATCH` | `/notes/{id}` | Update one row |
| `DELETE` | `/notes/{id}` | Delete one row |
| `PATCH` | `/notes?where={...}` | Update every row matching `where` |
| `DELETE` | `/notes?where={...}` | Delete every row matching `where` |

`/comments` has the same routes as `/notes`. The bulk `PATCH` and `DELETE` take `where` in the query
or in the JSON body, never both, and answer `400` without one. CRUD routes answer `{ count, data }`; `/count` answers
`{ count }`.

## Read a note with its comments

There is no port to `curl`. Call the API from the page's devtools console instead - `fetch` there
already goes to the Worker:

```js
const post = (path, body) =>
  fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(response => response.json());

const { data: note } = await post('/notes', { title: 'First note' });
await post('/comments', { noteId: note.id, text: 'A comment' });

const filter = encodeURIComponent(JSON.stringify({ include: [{ relation: 'comments' }] }));
await fetch(`/api/notes?filter=${filter}`).then(response => response.json());
// { count: 1, data: [{ id: '01a0cd7e-...', title: 'First note', ..., comments: [{ noteId: '01a0cd7e-...', text: 'A comment', ... }] }] }
```

## Test it

```bash
bun test
```

The smoke test starts `src/worker/index.ts` in a Bun Worker with an in-memory database, then calls
the controllers through `WorkerBFFTransport` - the same envelope the page sends. A second test starts
the Vite dev server and checks that the Worker gets its list of decorated classes.

## Where the data goes

| Variable | Set by | Meaning |
|---|---|---|
| `APP_ENV_PGLITE_DATA_DIR` | `bun run server:dev` and `bun run compile`, to `opfs-ahp://ignis-browser-bff` | Unset: an in-memory database that dies with the Worker |

Vite exposes the variable to the Worker as `import.meta.env.APP_ENV_PGLITE_DATA_DIR`; `bun test`
leaves it unset.

To clear the database, open devtools > Application > Storage and clear the site data.

## Change the schema

The models are the `pglite-quickstart` models. Generate the migration there, copy the new
`migration/NNNN_*.sql` file here, and add it to `MIGRATIONS` in
`src/worker/datasources/pglite.datasource.ts`.

## PGlite opens on the first request

The datasource is `@datasource({ driver: PGliteDriver, open: { on: 'first-use' } })`, so the Worker starts and listens without PGlite. The WASM boot (about 16 MB) and the migrations run when the first request that needs the database arrives, and requests that arrive meanwhile wait for that one open. A failed open rejects them all and the next request tries again.

## Many tabs, one database

PGlite on OPFS holds an access handle that is exclusive per origin. A second tab starting its own
Worker could not open the database.

`SharedBFFTransport` fixes that. It elects one tab with the Web Locks API to run the Worker, and the
other tabs forward their requests to it over a `BroadcastChannel`. Close the leading tab and another
tab takes over, with no reload.

## Production build

```bash
bun run compile
bun run vite preview
```

The preview runs on a different port, so it is a different origin: it does not see the database
the dev server wrote.

## Limits

- **Chrome is measured. Firefox is untested.** Desktop Safari caps OPFS access handles below what
  PGlite needs, so `opfs-ahp://` does not work there.
- **No sync.** The database starts empty and stays in the browser.
- `.configs/builders/vite.config.ts` excludes `@electric-sql/pglite` from `optimizeDeps`: pre-bundling breaks how
  PGlite finds its WASM files.

## Next

- [`@venizia/ignis-worker`](../../packages/core-worker) - the Worker host and transports
- [PGlite quickstart](../pglite-quickstart) - the same controllers behind an HTTP server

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
