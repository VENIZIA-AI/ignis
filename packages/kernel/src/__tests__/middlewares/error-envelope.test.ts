import { BaseAppErrorMiddleware, notFoundHandler } from '#src/middlewares/index';
import { z } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import { MessageTemplate } from '@venizia/ignis-helpers/core';
import type { ILogger, TLogLevel } from '@venizia/ignis-helpers/core';
import { getError, MessageCode } from '@venizia/ignis-helpers/core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
// The middleware reads the id from the context; both hosts put it there with this exact middleware,
// and importing it here is also what brings `requestId` into hono's `ContextVariableMap`.
import { requestId } from 'hono/request-id';
import { describe, expect, test } from 'bun:test';

const REQUEST_ID = 'req-kernel-envelope';

const REQUEST_URL = 'http://ignis.internal/orders/x';

const REQUEST_PATH = '/orders/x';

const ORDER_NOT_FOUND_CODE = 'server.sale.order.not_found';

/** The METHOD the middleware called, kept apart from the level it asked for: `logger.error(...)` and `logger.log('error', ...)` are different decisions and one of the assertions below turns on which was taken. */
type TLoggerSink = 'debug' | 'info' | 'warn' | 'error' | 'emerg' | 'log';

interface ILoggedLine {
  sink: TLoggerSink;
  level?: TLogLevel;
  message: string;
  args: Array<unknown>;
}

/** Records instead of printing: several assertions below are about WHICH sink the middleware chose, which a silenced logger cannot answer. */
class RecordingLogger implements ILogger {
  readonly lines: Array<ILoggedLine> = [];

  private record(opts: ILoggedLine) {
    this.lines.push(opts);
  }

  debug(message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'debug', message, args });
  }

  info(message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'info', message, args });
  }

  warn(message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'warn', message, args });
  }

  error(message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'error', message, args });
  }

  emerg(message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'emerg', message, args });
  }

  log(level: TLogLevel, message: string, ...args: Array<unknown>): void {
    this.record({ sink: 'log', level, message, args });
  }

  for(_methodName: string): ILogger {
    return this;
  }

  /** Every recorded line rendered as one string - what an operator would actually read. */
  rendered(): string {
    return this.lines
      .map((line) => {
        return [line.message, ...line.args.map(String)].join(' ');
      })
      .join('\n');
  }

  linesFrom(opts: { sink: TLoggerSink }): Array<ILoggedLine> {
    return this.lines.filter((line) => {
      return line.sink === opts.sink;
    });
  }
}

/** A shape the assertions read, open to the other keys the envelope carries. */
type TOpen<Shape> = Shape & { [key: string]: unknown };

/** The error envelope as the assertions read it. */
type TEnvelopeBody = TOpen<{
  message: string;
  requestId: string;
  statusCode: number;
  error?: unknown;
  details: TOpen<{ stack?: string; cause?: unknown }>;
  extra: TOpen<{
    apiKey?: string;
    dsn?: string;
    requestPayload: TOpen<{ password?: string; card?: string }>;
    upstream: TOpen<{ message?: string; stack?: string }>;
  }>;
  normalized: TOpen<{ code?: string; args: TOpen<{ apiKey?: string }> }>;
}>;

const readEnvelope = async (response: Response): Promise<TEnvelopeBody> => {
  const text = await response.text();

  return JSON.parse(text);
};

interface IProbedResponse {
  status: number;
  contentType: string | null;
  body: TEnvelopeBody;
  logger: RecordingLogger;
}

/** Drives a real Hono app through the kernel middleware - the same path a host takes, with only the throw and the env binding varied. */
const probe = async (opts: {
  thrower: () => void;
  env?: Record<string, unknown>;
  middleware?: BaseAppErrorMiddleware;
  logger?: RecordingLogger;
  rootKey?: string;
  path?: string;
}): Promise<IProbedResponse> => {
  const logger = opts.logger ?? new RecordingLogger();
  const middleware =
    opts.middleware ?? new BaseAppErrorMiddleware({ logger, rootKey: opts.rootKey });

  const application = new Hono();
  application.use(
    '*',
    requestId({
      generator: () => {
        return REQUEST_ID;
      },
    }),
  );
  application.get(REQUEST_PATH, () => {
    opts.thrower();

    return new Response('unreachable');
  });
  application.onError(middleware.value());
  application.notFound(notFoundHandler());

  const url = `http://ignis.internal${opts.path ?? REQUEST_PATH}`;
  const response = await application.request(new Request(url), undefined, opts.env);

  const body = await readEnvelope(response);

  return {
    status: response.status,
    contentType: response.headers.get(HTTP.Headers.CONTENT_TYPE),
    body,
    logger,
  };
};

const throwIntentional = () => {
  throw getError({
    statusCode: HTTP.ResultCodes.RS_4.NotFound,
    message: 'Order not found',
    messageCode: ORDER_NOT_FOUND_CODE,
    orderId: 'ord-991',
  });
};

const throwUnexpected = () => {
  throw new TypeError('relation "orders" does not exist - SELECT * FROM orders WHERE id = $1');
};

const throwZod = () => {
  const schema = z.object({
    quantity: z.number().refine(
      (n) => {
        return Number.isInteger(n * 10000);
      },
      {
        message: 'Must not exceed 4 decimal places',
        params: { code: 'numeric.decimal.too_many_places' },
      },
    ),
  });

  const parsed = schema.safeParse({ quantity: 1.23456 });

  if (parsed.success) {
    throw getError({ message: 'expected the schema to reject this input' });
  }

  throw parsed.error;
};

/**
 * The envelope is KERNEL-owned, and both hosts render it from this one class. `core-worker`'s
 * `error-shape-parity.test.ts` compares the two hosts against EACH OTHER, so a change made here
 * moves both sides at once and passes parity untouched. These are the one-sided pins parity cannot
 * be: the exact body a client parses, asserted whole.
 */
describe('the error envelope - the exact body every IGNIS host returns', () => {
  test('an intentional ApplicationError keeps its status, message and code', async () => {
    const { status, contentType, body } = await probe({ thrower: throwIntentional });

    expect(status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(contentType).toContain(HTTP.HeaderValues.APPLICATION_JSON);
    expect<unknown>(body).toEqual({
      message: 'Order not found',
      statusCode: HTTP.ResultCodes.RS_4.NotFound,
      normalized: { text: 'Order not found', code: ORDER_NOT_FOUND_CODE, args: {} },
      requestId: REQUEST_ID,
      extra: { orderId: 'ord-991' },
      details: { url: REQUEST_URL, path: REQUEST_PATH },
    });
  });

  test('an unexpected throw is 500, and neither its message nor its stack reaches the client', async () => {
    const { status, body } = await probe({ thrower: throwUnexpected });

    expect(status).toBe(HTTP.ResultCodes.RS_5.InternalServerError);
    expect<unknown>(body).toEqual({
      message: 'Internal Server Error',
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      normalized: {
        text: 'Internal Server Error',
        code: MessageCode.DEFAULT,
        args: {},
      },
      requestId: REQUEST_ID,
      details: { url: REQUEST_URL, path: REQUEST_PATH },
    });
    expect(JSON.stringify(body)).not.toContain('SELECT');
    expect(JSON.stringify(body)).not.toContain('does not exist');
  });

  test('a ZodError builds its own 422 envelope, and keeps per-field feedback even sanitized', async () => {
    const { status, body } = await probe({ thrower: throwZod });

    expect(status).toBe(HTTP.ResultCodes.RS_4.UnprocessableEntity);
    expect<unknown>(body).toEqual({
      message: 'Must not exceed 4 decimal places',
      statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
      normalized: {
        text: 'Must not exceed 4 decimal places',
        code: 'numeric.decimal.too_many_places',
        args: {},
      },
      requestId: REQUEST_ID,
      details: {
        url: REQUEST_URL,
        path: REQUEST_PATH,
        // Deliberate: `cause` carries the field-level issues a form needs to render, and survives
        // sanitization because it is the client's own input echoed back, never server internals.
        cause: [
          {
            path: 'quantity',
            message: 'Must not exceed 4 decimal places',
            code: 'custom',
          },
        ],
      },
    });
  });

  test('an unrouted path answers JSON, never Hono text/plain - a UI calls response.json() on it', async () => {
    const { status, contentType, body } = await probe({
      thrower: throwIntentional,
      path: '/orders/nothing-here',
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(contentType).toContain(HTTP.HeaderValues.APPLICATION_JSON);
    expect<unknown>(body).toEqual({
      message: 'URL NOT FOUND',
      statusCode: HTTP.ResultCodes.RS_4.NotFound,
      requestId: REQUEST_ID,
      path: '/orders/nothing-here',
      url: 'http://ignis.internal/orders/nothing-here',
    });
  });

  test('rootKey wraps the whole envelope and changes nothing inside it', async () => {
    const unwrapped = await probe({ thrower: throwIntentional });
    const wrapped = await probe({ thrower: throwIntentional, rootKey: 'error' });

    expect(Object.keys(wrapped.body)).toEqual(['error']);
    expect(wrapped.body.error).toEqual(unwrapped.body);
  });
});

/** Hono's own middlewares and validators throw `HTTPException`, which carries `status`, not `statusCode`. */
describe('a Hono HTTPException keeps its client status', () => {
  test('a 4xx keeps its status and its message, sanitized environment or not', async () => {
    const { status, body } = await probe({
      thrower: () => {
        throw new HTTPException(HTTP.ResultCodes.RS_4.Unauthorized, { message: 'Unauthorized' });
      },
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.Unauthorized);
    expect<unknown>(body).toEqual({
      message: 'Unauthorized',
      statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
      normalized: { text: 'Unauthorized', code: MessageCode.DEFAULT, args: {} },
      requestId: REQUEST_ID,
      details: { url: REQUEST_URL, path: REQUEST_PATH },
    });
  });

  test("Hono's validator on a malformed JSON body is a 400, not a 500", async () => {
    const application = new Hono();
    application.use(
      '*',
      requestId({
        generator: () => {
          return REQUEST_ID;
        },
      }),
    );
    application.post(
      REQUEST_PATH,
      validator('json', (value) => {
        return value;
      }),
      (context) => {
        return context.json({ reached: true });
      },
    );
    application.onError(new BaseAppErrorMiddleware({ logger: new RecordingLogger() }).value());

    const response = await application.request(REQUEST_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });
    const body = await readEnvelope(response);

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(body.message).toBe('Malformed JSON in request body');
  });

  test('a 5xx stays an unexpected 500 whose message never reaches the client', async () => {
    const { status, body } = await probe({
      thrower: () => {
        throw new HTTPException(HTTP.ResultCodes.RS_5.ServiceUnavailable, {
          message: 'upstream 10.0.0.7:5432 refused',
        });
      },
    });

    expect(status).toBe(HTTP.ResultCodes.RS_5.InternalServerError);
    expect(body.message).toBe('Internal Server Error');
    expect(JSON.stringify(body)).not.toContain('10.0.0.7');
  });
});

describe('the level a failed request is logged at', () => {
  const levelsOf = async (thrower: () => void) => {
    const { logger } = await probe({ thrower });

    return logger.linesFrom({ sink: 'log' }).map((line) => {
      return line.level;
    });
  };

  const refusal = (opts: { statusCode: number; logLevel?: TLogLevel }) => {
    return () => {
      throw getError({ ...opts, message: 'refused' });
    };
  };

  const rows: Array<{ statusCode: number; level: TLogLevel }> = [
    { statusCode: 400, level: 'error' },
    { statusCode: 401, level: 'warn' },
    { statusCode: 403, level: 'warn' },
    { statusCode: 404, level: 'warn' },
    { statusCode: 409, level: 'error' },
    { statusCode: 422, level: 'error' },
    { statusCode: 500, level: 'error' },
    { statusCode: 503, level: 'error' },
  ];

  test.each(rows)('$statusCode is logged at $level', async (row) => {
    const levels = await levelsOf(refusal({ statusCode: row.statusCode }));

    expect(levels).toEqual([row.level]);
  });

  test('a Hono HTTPException 401 is logged at warn', async () => {
    const levels = await levelsOf(() => {
      throw new HTTPException(401, { message: 'refused' });
    });

    expect(levels).toEqual(['warn']);
  });

  test('a logLevel the throw site set wins', async () => {
    const raised = await levelsOf(refusal({ statusCode: 401, logLevel: 'error' }));
    const lowered = await levelsOf(refusal({ statusCode: 500, logLevel: 'info' }));

    expect([raised, lowered]).toEqual([['error'], ['info']]);
  });

  const unexpected = [
    {
      name: 'a foreign error with statusCode 404',
      failure: Object.assign(new Error('upstream'), { statusCode: 404 }),
    },
    {
      name: 'a malformed logLevel on a 404',
      failure: Object.assign(getError({ statusCode: 404, message: 'gone' }), { logLevel: 'loud' }),
    },
  ];

  test.each(unexpected)('$name is logged at error', async (row) => {
    const levels = await levelsOf(() => {
      throw row.failure;
    });

    expect(levels).toEqual(['error']);
  });
});

/**
 * The two host reads - the ambient environment name and the error formatter - are the ONLY reason
 * this class could not be browser-pure, so both are seams. A regression that inlined either would
 * pass every shape assertion above while silently disabling `@venizia/ignis`'s subclass.
 */
describe('the environment read is a seam, and it fails closed', () => {
  test('the kernel default resolves no environment at all, and sanitizes because of it', async () => {
    const { body } = await probe({ thrower: throwUnexpected });

    expect(body.message).toBe('Internal Server Error');
    expect(body.details.stack).toBeUndefined();
    expect(body.details.cause).toBeUndefined();
  });

  test('a browser has no environment to be wrong about, so the absence is logged at debug', async () => {
    const { logger } = await probe({ thrower: throwUnexpected });

    expect(logger.linesFrom({ sink: 'debug' }).length).toBe(1);
    expect(logger.linesFrom({ sink: 'debug' })[0].message).toContain('No ambient environment');
    // `logger.error` is the sink the SERVER subclass uses for a misconfigured env. Shouting it on
    // every request in a browser buries the error the reader opened the console for. The thrown
    // error itself still reaches the log, through `logger.log(level, ...)` - a different call.
    expect(logger.linesFrom({ sink: 'error' }).length).toBe(0);
    expect(
      logger.linesFrom({ sink: 'log' }).map((line) => {
        return line.level;
      }),
    ).toEqual(['error']);
  });

  test('a host that HAS an ambient environment gets the misconfiguration line instead', async () => {
    const logger = new RecordingLogger();
    await probe({
      thrower: throwUnexpected,
      // The `environment` option PRESENT is what says "this host has one" - even when the read comes
      // back undefined. That is the whole distinction, and it is now one option rather than two hooks.
      middleware: new BaseAppErrorMiddleware({
        logger,
        environment: () => {
          return undefined;
        },
      }),
      logger,
    });

    expect(logger.linesFrom({ sink: 'debug' }).length).toBe(0);
    expect(logger.linesFrom({ sink: 'error' }).length).toBe(1);
    expect(logger.rendered()).toContain('INVALID ENV IDENTIFIER');
  });

  test('the environment option is honoured - this is how the server restores NODE_ENV', async () => {
    const logger = new RecordingLogger();
    const { body } = await probe({
      thrower: throwUnexpected,
      middleware: new BaseAppErrorMiddleware({
        logger,
        environment: () => {
          return 'development';
        },
      }),
      logger,
    });

    expect(body.message).toContain('relation "orders" does not exist');
    expect(typeof body.details.stack).toBe('string');
  });

  test('the Hono env binding is read first, which is the only env channel a Worker has', async () => {
    const { body } = await probe({ thrower: throwUnexpected, env: { NODE_ENV: 'development' } });

    expect(body.message).toContain('relation "orders" does not exist');
    expect(typeof body.details.stack).toBe('string');
  });

  test('an unrecognized environment name is production, not development', async () => {
    const { body } = await probe({ thrower: throwUnexpected, env: { NODE_ENV: 'staging' } });

    expect(body.message).toBe('Internal Server Error');
    expect(body.details.stack).toBeUndefined();
  });

  test('the log scope comes from new.target, so a subclass logs under its own name', () => {
    class AppErrorMiddleware extends BaseAppErrorMiddleware {}

    expect(new BaseAppErrorMiddleware().scope).toBe(BaseAppErrorMiddleware.name);
    expect(new AppErrorMiddleware().scope).toBe(AppErrorMiddleware.name);
  });
});

/** This is the last-resort handler: anything it throws turns a handled failure into an unhandled one, and over the Worker channel that is silence rather than a 500. */
describe('the handler survives what a throw site can attach to an error', () => {
  const throwWithExtra = (extra: Record<string, unknown>) => {
    return () => {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        message: 'unserializable extra',
        extra,
      });
    };
  };

  /**
   * The response renders `extra` through the same redaction as the log, and a value JSON refuses becomes text (a BigInt)
   * or a marker (a cycle reads `[Circular]`), so the authored status survives it: the client gets the 409 the
   * throw site chose, with a well-formed body.
   */
  const expectAuthoredStatus = (opts: { status: number; body: TEnvelopeBody }) => {
    expect(opts.status).toBe(HTTP.ResultCodes.RS_4.Conflict);
    expect(opts.body.requestId).toBe(REQUEST_ID);
    expect(opts.body.statusCode).toBe(HTTP.ResultCodes.RS_4.Conflict);
    expect(typeof opts.body.normalized.code).toBe('string');
  };

  test('a cycle in `extra` renders as [Circular] in the log, never as a throw', async () => {
    const cyclic: Record<string, unknown> = { orderId: 'ord-991' };
    cyclic.self = cyclic;

    const { status, contentType, body, logger } = await probe({ thrower: throwWithExtra(cyclic) });

    expect(logger.rendered()).toContain('[Circular]');
    expect(logger.rendered()).not.toContain('[unrenderable]');
    expect(contentType).toContain(HTTP.HeaderValues.APPLICATION_JSON);
    expectAuthoredStatus({ status, body });
    expect<unknown>(body.extra).toEqual({
      orderId: 'ord-991',
      self: { orderId: 'ord-991', self: '[Circular]' },
    });
  });

  test('a BigInt in `extra` is rendered in the log, not collapsed to the unrenderable marker', async () => {
    const { status, contentType, body, logger } = await probe({
      thrower: throwWithExtra({ rows: 9007199254740993n }),
    });

    expect(logger.rendered()).toContain('9007199254740993');
    expect(logger.rendered()).not.toContain('[unrenderable]');
    expect(contentType).toContain(HTTP.HeaderValues.APPLICATION_JSON);
    expectAuthoredStatus({ status, body });
    expect<unknown>(body.extra).toEqual({ rows: '9007199254740993' });
  });

  /** `extra` is whatever a throw site chose to attach, and in a Worker this fragment lands in the browser console. */
  test('a secret-shaped key in `extra` is redacted in the log', async () => {
    const { logger } = await probe({
      thrower: () => {
        throw getError({ message: 'leaky extra', extra: { apiKey: 'sk-live-must-not-appear' } });
      },
    });

    expect(logger.rendered()).toContain('[REDACTED]');
    expect(logger.rendered()).not.toContain('sk-live-must-not-appear');
  });
});

describe('the `extra` a response carries', () => {
  const throwWithStatus = (opts: { statusCode: number; extra: Record<string, unknown> }) => {
    return () => {
      throw getError({
        statusCode: opts.statusCode,
        message: 'upstream failed',
        extra: opts.extra,
      });
    };
  };

  const secrets = {
    apiKey: 'sk_live_SECRET',
    requestPayload: { card: 'visible-card', password: 'hunter2' },
    dsn: 'postgres://app:hunter2@10.0.3.7/prod',
  };

  const production = () => {
    return new BaseAppErrorMiddleware({ logger: new RecordingLogger() });
  };

  const development = () => {
    return new BaseAppErrorMiddleware({
      logger: new RecordingLogger(),
      environment: () => {
        return 'development';
      },
    });
  };

  test('in production a client error carries it with secret-shaped keys masked', async () => {
    const { status, body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({ statusCode: HTTP.ResultCodes.RS_4.Conflict, extra: secrets }),
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.Conflict);
    expect(body.extra.apiKey).toBe('[REDACTED]');
    expect(body.extra.dsn).toBe('[REDACTED]');
    expect(body.extra.requestPayload.password).toBe('[REDACTED]');
    expect(body.extra.requestPayload.card).toBe('visible-card');
    expect(JSON.stringify(body)).not.toContain('sk_live_SECRET');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });

  test('in production a server error carries none', async () => {
    const { status, body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        extra: secrets,
      }),
    });

    expect(status).toBe(HTTP.ResultCodes.RS_5.BadGateway);
    expect(body.extra).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('sk_live_SECRET');
  });

  test('in production a server error keeps only the correlation ids', async () => {
    const { body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
        extra: {
          requestId: 'req-up-1',
          upstreamRequestIds: ['a', 'b'],
          details: { indexed: 40 },
          apiKey: 'sk_live_SECRET',
        },
      }),
    });

    expect<unknown>(body.extra).toEqual({ requestId: 'req-up-1', upstreamRequestIds: ['a', 'b'] });
  });

  test('the correlation-id allowance carries only short strings', async () => {
    const { body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        extra: {
          requestId: { dsn: 'postgres://u:p@h/db' },
          upstreamRequestIds: ['ok', 'x'.repeat(200)],
        },
      }),
    });

    expect(body.extra).toBeUndefined();
  });

  test('in production the masking holds with the logger switch off', async () => {
    const previous = process.env.APP_ENV_LOGGER_DO_REDACT;
    process.env.APP_ENV_LOGGER_DO_REDACT = 'false';

    try {
      const { body } = await probe({
        middleware: production(),
        thrower: throwWithStatus({ statusCode: HTTP.ResultCodes.RS_4.Conflict, extra: secrets }),
      });

      expect(body.extra.apiKey).toBe('[REDACTED]');
    } finally {
      if (previous === undefined) {
        delete process.env.APP_ENV_LOGGER_DO_REDACT;
      } else {
        process.env.APP_ENV_LOGGER_DO_REDACT = previous;
      }
    }
  });

  test('outside production a server error keeps it, masked', async () => {
    const { status, body } = await probe({
      middleware: development(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        extra: secrets,
      }),
    });

    expect(status).toBe(HTTP.ResultCodes.RS_5.BadGateway);
    expect(body.extra.apiKey).toBe('[REDACTED]');
    expect(body.extra.requestPayload.card).toBe('visible-card');
  });

  test('in production a function-valued toJSON in extra cannot add keys after the redaction', async () => {
    const { body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        extra: {
          blob: {
            toJSON: () => {
              return { apiKey: 'TOJSON_SECRET' };
            },
          },
        },
      }),
    });

    expect(JSON.stringify(body)).not.toContain('TOJSON_SECRET');
  });

  test('in production a nested error in extra carries no stack', async () => {
    const { body } = await probe({
      middleware: production(),
      thrower: throwWithStatus({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        extra: { upstream: new Error('upstream refused') },
      }),
    });

    expect(body.extra.upstream.message).toBe('upstream refused');
    expect(body.extra.upstream.stack).toBeUndefined();
  });

  test('in production the message args are masked by key name', async () => {
    const { status, body } = await probe({
      middleware: production(),
      thrower: () => {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_4.Conflict,
          message: 'upstream %{name} failed',
          messageArgs: { name: 'payments', apiKey: 'sk_live_ARGS' },
        });
      },
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.Conflict);
    expect(body.normalized.args.apiKey).toBe('[REDACTED]');
    expect(JSON.stringify(body)).not.toContain('sk_live_ARGS');
  });

  test('an error without `extra` has none', async () => {
    const { body } = await probe({ thrower: throwIntentional });

    expect<unknown>(body.extra).toEqual({ orderId: 'ord-991' });

    const bare = await probe({
      thrower: () => {
        throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'gone' });
      },
    });

    expect(bare.body.extra).toBeUndefined();
  });
});

/** The default formatter is the browser-pure one; `@venizia/ignis` swaps in `ErrorPrettier`, which reaches `node:util`. */
describe('the log fragment the pure formatter builds', () => {
  class ExposedMiddleware extends BaseAppErrorMiddleware {
    format(opts: {
      error: unknown;
      messageCode?: string;
      extra?: unknown;
      includeStack?: boolean;
      maxStackFrames?: number;
    }): string {
      return this.formatError(opts);
    }
  }

  test('it names the error, its message and its code, one dash-prefixed line each', () => {
    const rendered = new ExposedMiddleware().format({
      error: new TypeError('boom'),
      messageCode: 'server.core.boom',
      includeStack: false,
    });

    expect(rendered.split('\n')).toEqual([
      '- name: TypeError',
      '- message: boom',
      '- code: server.core.boom',
    ]);
  });

  test('maxStackFrames caps the frames, so an intentional error does not dump its caller chain', () => {
    const error = new TypeError('boom');
    error.stack = ['TypeError: boom', '    at one', '    at two', '    at three'].join('\n');

    const rendered = new ExposedMiddleware().format({ error, maxStackFrames: 2 });
    const frames = rendered.split('\n').filter((line) => {
      return line.trimStart().startsWith('at ');
    });

    expect(frames).toEqual(['    at one', '    at two']);
  });

  test('a thrown non-Error still renders, because the handler must not care what was thrown', () => {
    const rendered = new ExposedMiddleware().format({ error: { code: 42 } });

    expect(rendered).toBe('- message: {"code":42}');
  });

  test('the message and the stack frames carry no credential', () => {
    const error = new TypeError('connect failed postgres://ada:hunter2@db:5432/app');
    error.stack = ['TypeError: x', '    at connect (postgres://ada:hunter2@db/app:1:1)'].join('\n');

    const rendered = new ExposedMiddleware().format({ error });

    expect(rendered).not.toContain('hunter2');
    expect(rendered).toContain('postgres://ada:[REDACTED]@db:5432/app');
  });

  test('a thrown string and a string extra carry no credential', () => {
    const thrown = new ExposedMiddleware().format({
      error: 'connect failed postgres://ada:hunter2@db/app',
    });
    const extra = new ExposedMiddleware().format({
      error: new TypeError('boom'),
      extra: 'dsn postgres://ada:hunter2@db/app',
      includeStack: false,
    });

    expect(thrown).not.toContain('hunter2');
    expect(extra).not.toContain('hunter2');
    expect(extra).toContain('[REDACTED]');
  });

  test('with the logger switch off the message prints as written', () => {
    const previous = process.env.APP_ENV_LOGGER_DO_REDACT;
    process.env.APP_ENV_LOGGER_DO_REDACT = 'false';

    try {
      const rendered = new ExposedMiddleware().format({
        error: new TypeError('connect failed postgres://ada:hunter2@db/app'),
        includeStack: false,
      });

      expect(rendered).toContain('hunter2');
    } finally {
      if (previous === undefined) {
        delete process.env.APP_ENV_LOGGER_DO_REDACT;
      } else {
        process.env.APP_ENV_LOGGER_DO_REDACT = previous;
      }
    }
  });
});

const ITEM_LOCKED_CODE = 'server.inventory.item.locked';

const ITEM_LOCKED_TEXT = 'Item %{itemName} is locked by %{orderCount} open orders.';

const throwItemLocked = (opts: { messageArgs: Record<string, unknown> }) => {
  return () => {
    throw getError({
      error: {
        message: { text: ITEM_LOCKED_TEXT, code: ITEM_LOCKED_CODE },
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
      },
      messageArgs: opts.messageArgs,
    });
  };
};

const developmentProbe = (opts: { thrower: () => void }) => {
  const logger = new RecordingLogger();

  return probe({
    thrower: opts.thrower,
    middleware: new BaseAppErrorMiddleware({
      logger,
      environment: () => {
        return 'development';
      },
    }),
    logger,
  });
};

/** `message` is what a toast falls back to when the client has no translation for the code, so it is filled; `normalized.text` is what a translator keys on, so it is not. */
describe('the response message fills its %{key} placeholders', () => {
  test('message is rendered from normalized.args, and normalized.text keeps the template', async () => {
    const { status, body } = await probe({
      thrower: throwItemLocked({ messageArgs: { itemName: 'Latte', orderCount: 3 } }),
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.Conflict);
    expect(body.message).toBe('Item Latte is locked by 3 open orders.');
    expect(body.normalized).toEqual({
      text: ITEM_LOCKED_TEXT,
      code: ITEM_LOCKED_CODE,
      args: { itemName: 'Latte', orderCount: 3 },
    });
  });

  test('the log keeps the template, so an arg never leaves the redacted args map', async () => {
    const { logger } = await probe({
      thrower: throwItemLocked({ messageArgs: { itemName: 'Latte', orderCount: 3 } }),
    });

    expect(logger.rendered()).toContain(`- message: ${ITEM_LOCKED_TEXT}`);
    // The value is logged in the redacted args line, never inside the message.
    expect(logger.rendered()).toContain('- args: {"itemName":"Latte","orderCount":3}');
    expect(logger.rendered().split('Latte')).toHaveLength(2);
  });

  test('a missing arg stays as written and logs one warning naming the code and the key', async () => {
    const { body, logger } = await developmentProbe({
      thrower: throwItemLocked({ messageArgs: { orderCount: 3 } }),
    });

    expect(body.message).toBe('Item %{itemName} is locked by 3 open orders.');
    expect(logger.linesFrom({ sink: 'warn' })).toEqual([
      {
        sink: 'warn',
        message: '[%s] MESSAGE PLACEHOLDER WITHOUT ARG | code: %s | keys: %s',
        args: [REQUEST_ID, ITEM_LOCKED_CODE, 'itemName'],
      },
    ]);
  });

  test('production renders what it can and stays silent about the missing arg', async () => {
    const { body, logger } = await probe({
      thrower: throwItemLocked({ messageArgs: { orderCount: 3 } }),
    });

    expect(body.message).toBe('Item %{itemName} is locked by 3 open orders.');
    expect(logger.linesFrom({ sink: 'warn' })).toEqual([]);
  });

  test('an unexpected error is not a template - a %{...} in its raw text is neither filled nor warned about', async () => {
    const { body, logger } = await developmentProbe({
      thrower: () => {
        throw new TypeError('format %{x} failed');
      },
    });

    expect(body.message).toBe('format %{x} failed');
    expect(logger.linesFrom({ sink: 'warn' })).toEqual([]);
  });
});

describe('MessageTemplate.render', () => {
  test('null and false are values; undefined and an inherited key are missing', () => {
    const args = Object.assign(Object.create({ inherited: 'no' }), {
      gone: undefined,
      nil: null,
      off: false,
    });

    expect(MessageTemplate.render({ text: '%{nil} %{off} %{gone} %{inherited}', args })).toEqual({
      text: 'null false %{gone} %{inherited}',
      missing: ['gone', 'inherited'],
    });
  });

  test('a value String() cannot convert leaves its placeholder instead of throwing', () => {
    expect(MessageTemplate.render({ text: 'x %{a}', args: { a: Object.create(null) } })).toEqual({
      text: 'x %{a}',
      missing: [],
    });
  });
});

/** Hono 5 hands `onError` an `Error` with the thrown value as its `cause`; a string is kept as the message. */
describe('a thrown value that is not an Error', () => {
  const SECRET = 'postgres://admin:hunter2@db.internal/orders';

  test.each([
    [
      'a string',
      () => {
        return SECRET;
      },
    ],
    [
      'a plain object',
      () => {
        return { dsn: SECRET, code: 'E_RAW' };
      },
    ],
    [
      'null',
      () => {
        return null;
      },
    ],
    [
      'a number',
      () => {
        return 42;
      },
    ],
  ])(
    '%s is the 500 envelope with nothing of it in the body, logged like any unexpected error',
    async (_label, value) => {
      const { status, contentType, body, logger } = await probe({
        thrower: () => {
          throw value();
        },
      });

      expect(status).toBe(HTTP.ResultCodes.RS_5.InternalServerError);
      expect(contentType).toContain(HTTP.HeaderValues.APPLICATION_JSON);
      expect(body.message).toBe('Internal Server Error');
      expect(body.requestId).toBe(REQUEST_ID);
      expect(JSON.stringify(body)).not.toContain('hunter2');
      expect(JSON.stringify(body)).not.toContain('E_RAW');
      const baseline = await probe({ thrower: throwUnexpected });

      expect(
        logger.lines.map((line) => {
          return line.sink;
        }),
      ).toEqual(
        baseline.logger.lines.map((line) => {
          return line.sink;
        }),
      );
    },
  );
});
