# Server Info

How does a browser or mobile client measure its clock skew against your backend without depending on internal `/health/*` endpoints that operators may block? `ServerInfoComponent` mounts a public, cache-disabled clock route at `GET /server/info/time`.

> [!IMPORTANT] Public by design
> Every route under `/server/info/*` has no authentication and no secret key. It exposes only data safe to publish publicly - never runtime versions, PIDs, memory usage, or environment names (those belong in the gated [`/health/stats`](./health-check)).

## Quick start

Register the component in `preConfigure()`:

```typescript
import { BaseApplication, ServerInfoComponent, type TValueOrPromise } from '@venizia/ignis';

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.component(ServerInfoComponent);
  }
}
```

```bash
curl -i localhost:3000/server/info/time
# cache-control: no-store
```

```json
{
  "server": {
    "date": "2026-11-10",
    "time": "15:00:00.123",
    "epoch": 1794297600123,
    "iso": "2026-11-10T15:00:00.123+07:00"
  },
  "tz": "Asia/Ho_Chi_Minh",
  "utc": { "offset": "+07:00", "minutes": 420, "iso": "2026-11-10T08:00:00.123Z" }
}
```

Every field comes from one captured instant, and the route always sends `Cache-Control: no-store` so proxies and service workers never serve a stale clock. Unlike the HTTP `Date` header (which only has one-second precision and may be rewritten by proxies), `server.epoch` gives millisecond precision directly from your server.

## Computing clock skew on a client

Measure the round trip with `Date.now()` (not `performance.now()`) and assume the server stamped the response at the midpoint:

```typescript
const t0 = Date.now();
const response = await fetch('/server/info/time');
const t1 = Date.now();

const { server } = await response.json();
const skewMs = server.epoch - (t0 + t1) / 2;

const serverNow = () => {
  return Date.now() + skewMs;
};
```

- `skewMs > 0` means the client clock is behind the server; `skewMs < 0` means it is ahead.
- Error is bounded by half the round trip `(t1 - t0) / 2`; sample a few calls and keep the lowest round-trip measurement if you need tighter accuracy.

## Customize the base path

Pass options at registration (overrides any prior binding on `ServerInfoBindingKeys.SERVER_INFO_OPTIONS`):

```typescript
this.component(ServerInfoComponent, {
  options: { restOptions: { path: '/clock' } },
});
// Mounts GET /clock/time
```

Ensure your reverse proxy or API gateway exposes this path to clients.

## Caveats

- **Opposite sign from `getTimezoneOffset()`.** `utc.minutes` is positive east of UTC (`420` for `+07:00`, `-300` for `-05:00`). JavaScript's `Date.prototype.getTimezoneOffset()` counts minutes west of UTC (`-420` for `+07:00`) - do not mix the two signs.
- **Concurrent multi-app boot path race.** Like `HealthCheckComponent`, `ServerInfoComponent` applies `@controller({ path })` to the shared `ServerInfoController` class via `Reflect.decorate`, so booting two applications concurrently in one process with different `restOptions.path` values can race.
- **Do not pass untrusted time zones to `ServerInfoReporter.buildTime`.** `ServerInfoReporter` caches one `Intl.DateTimeFormat` per `timeZone` in an unbounded in-memory `Map`. Validate any caller-supplied `timeZone` before passing it to `buildTime({ timeZone })`.

## Reference

Import from `@venizia/ignis`: `ServerInfoComponent`, `ServerInfoController`, `ServerInfoReporter`, `ServerInfoBindingKeys`, `ServerInfoRESTPaths`, `ServerInfoCacheControls`, and types `IServerInfoOptions`, `IServerTime`.

### Options (`IServerInfoOptions`)

Bound at `ServerInfoBindingKeys.SERVER_INFO_OPTIONS` (`@app/server-info/options`).

| Option | Type | Default | Description |
|---|---|---|---|
| `restOptions.path` | `string` | `'/server/info'` | Base path for server info routes |

### Response fields (`IServerTime`)

| Field | Type | Meaning |
|---|---|---|
| `server.date` | `string` | Local calendar date in `tz` (`YYYY-MM-DD`) |
| `server.time` | `string` | Local wall-clock time in `tz` (`HH:mm:ss.SSS`) |
| `server.epoch` | `number` | Milliseconds since Unix epoch (`Date.now()`) - use for skew calculation |
| `server.iso` | `string` | Local ISO-8601 timestamp with offset |
| `tz` | `string` | Process IANA time zone (`TZ` or host setting) |
| `utc.offset` | `string` | Offset at response time (`+07:00`, adjusts for DST) |
| `utc.minutes` | `number` | Offset in minutes, positive east of UTC |
| `utc.iso` | `string` | Same instant in UTC ISO-8601 |

## See also

- [Health Check](./health-check) - Liveness probes and gated server diagnostics
- [All Components](./index) - Built-in components list
