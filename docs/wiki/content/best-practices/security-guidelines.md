# Security Guidelines

Critical security practices to protect your IGNIS application.

## 1. Secret Management

**Never hard-code secrets.** Use environment variables for all sensitive data.

| Environment | Where to Store Secrets |
|-------------|----------------------|
| Development | `.env` file (add to `.gitignore`) |
| Production | Cloud provider's secret manager (AWS Secrets Manager, Azure Key Vault, etc.) |

**Example `.env`:**
```bash
APP_ENV_APPLICATION_SECRET=your_strong_random_secret_here
APP_ENV_JWT_SECRET=another_strong_random_secret_here
APP_ENV_POSTGRES_PASSWORD=database_password_here
```

**Generate strong secrets:**
```bash
bun -e "console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'))"
```

### Redaction at Log Time

Never hard-coding a secret is not enough on its own. An options object holding one still ends up in a log line the moment it is passed to `logger.info('...: %s', opts)`. `@venizia/ignis-helpers` provides two primitives for exactly this:

| Function | Use For | Behavior |
|----------|---------|----------|
| `Redact.secrets({ value })` | Any object/array being logged | Recursively replaces every value whose key matches a secret-looking name with `'[REDACTED]'` |
| `Redact.urlCredentials({ url })` | A connection/broker URL string | Strips the password out of the URL's authority section |

`mqtts://user:hunter2@broker:8883` becomes `mqtts://user:[REDACTED]@broker:8883`. A value that doesn't parse as a URL, or one with no password, is returned unchanged.

```typescript
import { Redact } from '@venizia/ignis-helpers';

this.logger.info('[connect] Options: %s', Redact.secrets({ value: connectionOptions }));
this.logger.info('[connect] Broker: %s', Redact.urlCredentials({ url: brokerUrl }));
```

`Redact.secrets` matches on the **key name**, case-insensitively, at any depth:

- Options-object spellings: `password`, `passphrase`, `secret`, `token`, `apiKey`, `privateKey`, `credential`, `credentials`, `authorization`, `connectionString`, ...
- Any `*_token` / `*Token` key: `access_token`, `refresh_token`, `vaultToken`, ...
- Any `*_credential` / `*Credential` key, singular or plural: `dbCredential`, `api_credentials`, ...
- Named secrets: cloud and signing keys (`secretAccessKey`, `signingKey`, `encryptionKey`, `masterKey`, `hmacKey`, `licenseKey`), session and one-time values (`jwt`, `sessionId`, `sid`, `otp`, `totp`, `resetCode`, `verificationCode`, `authorization_code`), `signature` / `sig`, card and national-id numbers (`cvv`, `cardNumber`, `ssn`, `nationalId`), `passwd` / `pwd`, `redisURL` / `mongoURI`, and the kebab spellings (`id-token`, `refresh-token`, `client-secret`, `private-key`). Plain names such as `primaryKey`, `cacheKey` and `code` stay visible.

String values are scrubbed as well: the password of a url (`scheme://user:password@host`), a `Bearer` / `Basic` credential and credential-like query parameters (`access_token`, `signature`, `code`, ...) read `[REDACTED]` wherever they sit in a string, an `Error` message and stack included. The request log masks the OAuth callback `code` and `state` parameters.
- Vault wire keys: `client_token`, `secret_id`, `role_id`
- HTTP header spellings: `x-api-key`, `x-vault-token`, `cookie`, `set-cookie`, `proxy-authorization`, `www-authenticate`

It also handles the shapes naive redaction breaks on. An `Error` is reprojected so its non-enumerable `message`/`stack` survive. Cycles become `'[Circular]'`, and buffers/typed arrays are summarized as `[Binary N bytes]` instead of serialized.

These are the primitives the framework itself uses. MQTT broker URLs (`MQTTClientHelper`, see [Queue Helper](/extensions/helpers/queue/)) are redacted this way before they reach a log line. The outbound HTTP fetchers (`NativeFetcher`/`AxiosFetcher`, see [Network Helper](/extensions/helpers/network/)) write header names and no header value. They pass the URL whole: IGNIS's log formatter masks a URL password and credential-like query parameters, a logger of your own does not.

> [!WARNING]
> `APP_ENV_LOGGER_DO_REDACT=false` turns both functions into the identity function. It is a local-debugging kill-switch and must never be set in production. The check is fail-closed - only the literal string `false` disables redaction - and is read per call, so it can be flipped at runtime.

To keep the key masking on whatever the switch says, pass `force: true`: `Redact.secrets({ value, force: true })`, and the same option on `Redact.urlCredentials` and `toJSONSafe`. The logger never passes it, so the switch keeps working for log lines.

`force` masks by key name only, so a card number under `number` or an email under `email` is not masked. Its output is also the log-shaped copy, not a faithful document: strings over `APP_ENV_LOGGER_MAX_STRING_LENGTH` (2048 by default) are cut, a second reference to the same object reads `[Circular]`, and binary and `Map` values are summarized. Use it for a copy that is logged or inspected, not as the payload you write to a file or send to a third party.

## 2. Input Validation

**Always validate incoming data** with Zod schemas. IGNIS automatically rejects invalid requests.

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis';

const CreateUserRoute = {
  method: 'post',
  path: '/users',
  request: {
    body: OpenAPIResponse.jsonContent({
      schema: z.object({
        email: z.string().email(),           // Valid email
        age: z.number().int().min(18),       // Adult only
        role: z.enum(['user', 'admin']),     // Whitelist
      }),
    }),
  },
  responses: OpenAPIResponse.json({ /* ... */ }),
} as const;
```

**Validation happens automatically** - invalid requests never reach your handler.

## 3. Authentication & Authorization

Protect sensitive endpoints with `AuthenticateComponent`.

**Setup:**
```typescript
// application.ts
this.component(AuthenticateComponent);
```

**Protect routes:**
```typescript
const SecureRoute = {
  path: '/admin/users',
  authenticate: { strategies: [Authentication.STRATEGY_JWT] }, // Requires JWT
  // ...
};
```

> **Deep Dive:** See [Authentication Component](../extensions/components/authentication/) for full setup guide.

**Access user in protected routes:**
```typescript
import { Authentication } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';

// Declared once on IAuthUser (see "Read the claims your app adds" in the authentication guide):
// declare module '@venizia/ignis' { interface IAuthUser { roles?: Array<{ identifier: string }> } }

const user = context.get(Authentication.CURRENT_USER);
const isAdmin = user.roles?.some((role) => role.identifier === 'admin') ?? false;

if (!isAdmin) {
  throw getError({ statusCode: HTTP.ResultCodes.RS_4.Forbidden, message: 'Forbidden' });
}
```

## 4. Protecting Sensitive Data with Hidden Properties

Configure model properties that should **never be returned** through repository queries. Hidden properties are excluded at the SQL level - they never leave the database.

```typescript
@model({
  settings: {
    properties: { hidden: ['password', 'apiSecret', 'internalToken'] },
  },
})
export class User extends BaseRelationalEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    email: text('email').notNull(),
    password: text('password'),      // Never returned via repository
    apiSecret: text('api_secret'),   // Never returned via repository
  });
}
```

**Why SQL-level exclusion matters:**

| Approach | Security Level | Data Exposure Risk |
|----------|---------------|-------------------|
| Post-query filtering (JS) | Low | Data passes through network/memory |
| **SQL-level exclusion** | **High** | **Data never leaves database** |

**When you legitimately need hidden data** (e.g., password verification), use the connector directly:

```typescript
// For authentication - access password via connector
const connector = userRepository.connector;
const [user] = await connector
  .select({ id: User.schema.id, password: User.schema.password })
  .from(User.schema)
  .where(eq(User.schema.email, email));
```

> **Reference:** See [Hidden Properties](../references/base/models-reference.md#hidden-properties) for complete documentation.

## 5. File Upload Security

When handling file uploads, prevent **path traversal attacks** and ensure safe file handling.

### Path Traversal Prevention

**Problem:** Malicious filenames like `../../../etc/passwd` can write files outside intended directories.

**Solution:** Use `Multipart.sanitizeFilename()` to strip dangerous patterns:

```typescript
import { Multipart } from '@venizia/ignis-helpers';

// ❌ DANGEROUS - User-controlled filename
const unsafeFilename = req.body.filename; // Could be "../../../etc/passwd"
fs.writeFileSync(`./uploads/${unsafeFilename}`, data);

// ✅ SAFE - Sanitized filename
const safeFilename = Multipart.sanitizeFilename({ filename: req.body.filename });
fs.writeFileSync(`./uploads/${safeFilename}`, data);
```

**What `Multipart.sanitizeFilename()` does:**
- Extracts basename (removes directory paths)
- Removes dangerous characters (`../`, special chars)
- Replaces consecutive dots with single dot
- Returns `'download'` for empty/suspicious patterns

### Safe File Download Headers

Use `Multipart.contentDisposition()` for secure download responses:

```typescript
import { z } from '@hono/zod-openapi';
import { get, type TRouteContext } from '@venizia/ignis';
import { HTTP, Multipart } from '@venizia/ignis-helpers';

@get({
  configs: {
    path: '/:filename',
    request: {
      params: z.object({ filename: z.string() }),
    },
  },
})
async downloadFile(context: TRouteContext) {
  const { filename } = context.req.valid<{ filename: string }>('param');
  const safeFilename = Multipart.sanitizeFilename({ filename });
  const fileBuffer = await fs.readFile(`./uploads/${safeFilename}`);

  return new Response(fileBuffer, {
    headers: {
      [HTTP.Headers.CONTENT_TYPE]: 'application/octet-stream',
      [HTTP.Headers.CONTENT_DISPOSITION]: Multipart.contentDisposition({
        filename: safeFilename,
        type: 'attachment',
      }),
    },
  });
}
```

### Built-in Multipart Parsing

Use `Multipart.read()` for safe file uploads with automatic sanitization:

```typescript
import { post, type TRouteContext } from '@venizia/ignis';
import { HTTP, Multipart } from '@venizia/ignis-helpers';

@post({ configs: { path: '/upload' } })
async uploadFile(context: TRouteContext) {
  const { files } = await Multipart.read({
    context,
    storage: 'disk',        // or 'memory' for buffer
    uploadDir: './uploads', // Target directory
  });

  // Files are saved with sanitized names: timestamp-random-sanitized_name.ext
  return context.json(
    { uploaded: files.map(f => f.filename) },
    HTTP.ResultCodes.RS_2.Ok,
  );
}
```

**Security features:**
- Automatic filename sanitization
- Creates upload directory if missing
- Generates unique filenames (prevents overwrites)
- Returns file metadata (size, mimetype) for validation

> **Reference:** See [Request](../references/utilities/request.md) for full API documentation.

## 6. Secure Dependencies

Regularly audit and update dependencies:

```bash
# Check for vulnerabilities
bun audit

# Update dependencies
bun update
```

**Critical packages to keep updated:**
- `hono` - Web framework
- `jose` - JWT handling
- `drizzle-orm` - Database ORM
- `@venizia/ignis` - Framework core

## 7. CORS Configuration

Configure Cross-Origin Resource Sharing to control which domains can access your API.

CORS is configured in the application config, where the framework installs it first, before the request id and the body limit. A response the framework produces itself, such as a `413`, then carries the headers too.

**Default (Development):**
```typescript
// Allow all origins (ONLY for development)
config: { middlewares: { cors: { enable: true, origin: '*' } } }
```

**Production (Restrictive):**
```typescript
import { DurationUnits, HTTP } from '@venizia/ignis-helpers';

config: {
  middlewares: {
    cors: {
      enable: true,
      path: '/api/*',
      origin: ['https://yourdomain.com', 'https://app.yourdomain.com'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowHeaders: [HTTP.Headers.CONTENT_TYPE, HTTP.Headers.AUTHORIZATION, 'X-Request-ID'],
      exposeHeaders: ['X-Request-ID'],
      credentials: true,
      maxAge: { value: 24, unit: DurationUnits.HOUR }, // Cache preflight for 24 hours
    },
  },
}
```

**Dynamic Origin Validation:**
```typescript
config: {
  middlewares: {
    cors: {
      enable: true,
      path: '/api/*',
      origin: (origin: string) => {
        const allowedDomains = ['yourdomain.com', 'yourdomain.io'];

        // Refuse what is not a URL, such as the "null" origin
        if (!URL.canParse(origin)) {
          return null;
        }

        const { protocol, hostname } = new URL(origin);
        // The domain itself or a subdomain. The dot matters: without it, evilyourdomain.com passes
        const isAllowed = allowedDomains.some((domain) => {
          return hostname === domain || hostname.endsWith(`.${domain}`);
        });

        return protocol === 'https:' && isAllowed ? origin : null;
      },
    },
  },
}
```

> [!WARNING]
> `origin: '*'` with `credentials: true` is refused at boot: a browser rejects a wildcard origin on a credentialed request, and the pair is a security vulnerability.

## 8. Rate Limiting

Protect against brute force attacks and denial of service.

**Basic Rate Limiter:**
```typescript
import { HTTP } from '@venizia/ignis-helpers';
import { defineMiddleware } from 'hono/handler';

const rateLimiter = (opts: { windowMs: number; max: number }) => {
  const requests = new Map<string, { count: number; resetAt: number }>();

  return defineMiddleware(async (context, next) => {
    const ip = context.req.header('x-forwarded-for') ?? context.req.header('x-real-ip') ?? 'unknown';
    const now = Date.now();
    const record = requests.get(ip);

    if (!record || now > record.resetAt) {
      requests.set(ip, { count: 1, resetAt: now + opts.windowMs });
    } else if (record.count >= opts.max) {
      return context.json(
        {
          statusCode: HTTP.ResultCodes.RS_4.TooManyRequests,
          message: 'Too many requests. Please try again later.',
        },
        HTTP.ResultCodes.RS_4.TooManyRequests,
      );
    } else {
      record.count++;
    }

    await next();
  });
};

// Apply to sensitive endpoints
const server = this.getServer();
server.use('/api/auth/login', rateLimiter({ windowMs: 15 * 60 * 1000, max: 5 }));
server.use('/api/auth/register', rateLimiter({ windowMs: 60 * 60 * 1000, max: 10 }));
server.use('/api/*', rateLimiter({ windowMs: 60 * 1000, max: 100 }));
```

**Recommended Limits:**

| Endpoint | Window | Max Requests | Reason |
|----------|--------|--------------|--------|
| `/auth/login` | 15 min | 5 | Prevent brute force |
| `/auth/register` | 1 hour | 10 | Prevent spam accounts |
| `/auth/forgot-password` | 1 hour | 3 | Prevent email flooding |
| `/api/*` (general) | 1 min | 100 | General protection |

**Production Recommendation:** Use Redis-backed rate limiting for distributed deployments:

```typescript
import { AppEnvs, RedisSingleHelper } from '@venizia/ignis-helpers';

// Rate limiter with Redis for multi-instance deployments
const redisHelper = new RedisSingleHelper({
  name: 'rate-limiter',
  host: AppEnvs.get('APP_ENV_REDIS_HOST') ?? 'localhost',
  port: AppEnvs.get('APP_ENV_REDIS_PORT') ?? '6379',
  password: AppEnvs.get('APP_ENV_REDIS_PASSWORD', { defaultValue: '' }),
});

const distributedRateLimiter = async (opts: { key: string; max: number; windowSeconds: number }) => {
  const current = await redisHelper.incr({ key: opts.key });
  if (current === 1) {
    await redisHelper.expire({
      key: opts.key,
      expiresIn: { value: opts.windowSeconds, unit: DurationUnits.SECOND },
    });
  }
  return current <= opts.max;
};
```

## 9. SQL Injection Prevention

Drizzle ORM automatically parameterizes queries, protecting against SQL injection. However, **raw queries require care**.

**Safe (Parameterized):**
```typescript
// ✅ Repository methods are safe - queries are parameterized
await userRepository.find({
  filter: { where: { email: userInput } },
});

// ✅ Drizzle query builder is safe
await db.select().from(users).where(eq(users.email, userInput));

// ✅ sql`` template with placeholders is safe
await db.execute(sql`SELECT * FROM users WHERE email = ${userInput}`);
```

**Dangerous (String Interpolation):**
```typescript
// ❌ NEVER use string interpolation in raw SQL
const query = `SELECT * FROM users WHERE email = '${userInput}'`;
await db.execute(sql.raw(query)); // Vulnerable to SQL injection!

// ❌ NEVER build WHERE clauses with string concatenation
const condition = `status = '${status}' AND role = '${role}'`;
```

**If You Must Use Dynamic SQL:**
```typescript
// Use parameterized queries with sql.raw only for table/column names
const tableName = allowedTables.includes(input) ? input : 'default_table';
await db.execute(sql`SELECT * FROM ${sql.identifier(tableName)} WHERE id = ${id}`);
```

## 10. Security Headers

Add security headers to protect against common attacks:

```typescript
import { secureHeaders } from 'hono/secure-headers';

// Add security headers to all responses
this.getServer().use('*', secureHeaders({
  // Prevent clickjacking
  xFrameOptions: 'DENY',
  // Prevent MIME type sniffing
  xContentTypeOptions: 'nosniff',
  // Enable XSS filter
  xXssProtection: '1; mode=block',
  // Control referrer information
  referrerPolicy: 'strict-origin-when-cross-origin',
  // Content Security Policy
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'https:'],
  },
}));
```

## 11. Request Size Limits

Prevent denial of service through large payloads. Every route has a 5 MiB body limit unless you configure another. Prefer `configs.middlewares.bodyLimit` over
registering `hono/body-limit` yourself in `setupMiddlewares()`: the framework installs it right
after the request id, ahead of every other middleware, including the request spy - a limit
registered in `setupMiddlewares()` runs after all of that.

```typescript
import { SizeUnits } from '@venizia/ignis-helpers/common';

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    // ...the rest of IApplicationConfigs
    middlewares: { bodyLimit: { enable: true, maxSize: { value: 1, unit: SizeUnits.MEGABYTE } } },
  },
});
```

`configs.middlewares` is read before `staticConfigure()` runs. Pass it through the constructor's
`config` - or an application-config factory that builds that object - never by assigning
`this.configs.middlewares` inside `staticConfigure()` or a later hook: it is read too late to take
effect, and the application refuses to boot when it detects the value changed after the fact.

Over the limit answers `413` with `core.request.body_too_large`, or your own `onError`. See
[Body limit](/references/base/middlewares#body-limit-configs-middlewares-bodylimit) for `path`
scoping and the full option table. A route that takes larger bodies (an upload, an import) sets its own
limit with `BodyLimits.route({ maxSize })`; the 5 MiB default stands aside for it.

## 12. Logging Security Events

Log security-relevant events for monitoring and forensics:

```typescript
import { BaseService, type TRouteContext } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';

export class AuthService extends BaseService {
  async login(email: string, password: string, context: TRouteContext) {
    const ip = context.req.header('x-forwarded-for') ?? 'unknown';
    const userAgent = context.req.header('user-agent') ?? 'unknown';

    const user = await this.userRepository.findByEmail(email);

    if (!user || !await this.verifyPassword(password, user.password)) {
      // Log failed attempt - the user id when there is one, never the email
      this.logger.warn('[login] Failed login attempt | userId: %s | ip: %s | userAgent: %s',
        user?.id ?? 'unknown', ip, userAgent);
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.Unauthorized, message: 'Invalid credentials' });
    }

    // Log successful login
    this.logger.info('[login] Successful login | userId: %s | ip: %s', user.id, ip);

    return this.generateToken(user);
  }
}
```

### Error Responses Are Hardened in Production

The global error handler decides what a client sees by environment, and it is **fail-closed**: an unset or unrecognized `NODE_ENV` is treated as production. Only `NODE_ENV` values in the development set relax it.

| In production | Behavior |
|---|---|
| Unexpected errors | Replaced with a generic `"Internal Server Error"` - raw text may carry SQL, schema names or connection details |
| Database constraint errors (400) | Base message only; the driver's `Detail:` (which echoes row values like emails), `Table:` and `Constraint:` are stripped |
| A 5xx error, `getError` included | Keeps its status and `normalized.code`; the message is the generic `"Internal Server Error"` |
| `details.stack` / `details.cause` | Omitted |

The message of a 4xx `getError` is returned in every environment - so never put internal detail in one. Use `requestId` plus the server log to diagnose what the response no longer shows. See [Error Handling](./error-handling#the-error-response-shape).

**Events to Log:**
- Failed login attempts
- Successful logins
- Password changes
- Permission changes
- Suspicious activity (rate limit hits, invalid tokens)
- Admin actions

> [!NOTE]
> When logging a request or connection config that might carry credentials, wrap it in `Redact.secrets()` (or `Redact.urlCredentials()` for a URL) rather than logging it raw. See [Redaction at Log Time](#redaction-at-log-time) above. The framework's MQTT logging does this; its outbound HTTP logging writes no header value.

## Security Checklist

Before deploying to production, verify:

| Category | Check |
|----------|-------|
| **Secrets** | All secrets in environment variables, not in code |
| **Auth** | JWT tokens have reasonable expiration (15min - 24h) |
| **Input** | All user input validated with Zod schemas |
| **CORS** | Specific origins configured, not `*` |
| **Rate Limiting** | Applied to auth endpoints and general API |
| **Headers** | Security headers configured |
| **Logging** | Security events logged for monitoring |
| **Dependencies** | No known vulnerabilities (`bun audit`) |
| **HTTPS** | TLS configured for production |
| **Hidden Data** | Sensitive fields use `properties.hidden` |
| **Redaction** | `APP_ENV_LOGGER_DO_REDACT` is unset (never `false`) |
| **Error Leakage** | `NODE_ENV` set to a production value so responses are sanitized |

## See Also

- [Authentication Component](../extensions/components/authentication/) - JWT setup and configuration
- [Common Pitfalls](./common-pitfalls) - Security-related mistakes to avoid
- [Deployment Strategies](./deployment-strategies) - Secure deployment practices
