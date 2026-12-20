// Smoke test: boots the real application on a free port, connects Socket.IO clients over the real
// wire, and exercises authentication, Redis-backed room delivery, and rejection. Skipped when Redis
// is unreachable - `docker compose up -d` starts the Redis this example (and this test) expect on
// localhost:16380.
import { z } from '@hono/zod-openapi';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { SocketIOClientHelper, SocketIOConstants } from '@venizia/ignis-helpers/socket-io';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Application } from '../application';

const HOST = '127.0.0.1';

const REDIS_HOST = process.env.APP_ENV_REDIS_HOST ?? 'localhost';

const REDIS_PORT = Number(process.env.APP_ENV_REDIS_PORT ?? 16380);

const AUTH_TOKEN = process.env.APP_ENV_AUTH_TOKEN ?? 'demo-token';

/**
 * `describe`/`test.skipIf` need this decided before any `await` runs, and this file has no
 * `package.json` `"type": "module"` (nodenext then forbids top-level await) - so the probe itself
 * runs in a throwaway `bun -e` subprocess, which is exempt from that rule, and reports back via its
 * exit code.
 */
const isRedisReachable = (opts: { host: string; port: number }): boolean => {
  const probe = Bun.spawnSync({
    cmd: [
      'bun',
      '-e',
      `Promise.race([
        Bun.connect({
          hostname: ${JSON.stringify(opts.host)},
          port: ${opts.port},
          socket: { open: socket => socket.end(), data() {}, error() {} },
        }).then(() => true, () => false),
        new Promise(resolve => setTimeout(() => resolve(false), 1500)),
      ]).then(ok => process.exit(ok ? 0 : 1));`,
    ],
  });

  return probe.exitCode === 0;
};

const redisReachable = isRedisReachable({ host: REDIS_HOST, port: REDIS_PORT });

const MessageResponse = z.object({ sent: z.boolean(), room: z.string() });

/** Connects, authenticates, and resolves the client once the server confirms it. */
const connectAuthenticated = (opts: { baseURL: string; token?: string }) => {
  return new Promise<SocketIOClientHelper>((resolve, reject) => {
    const client: SocketIOClientHelper = new SocketIOClientHelper({
      identifier: 'smoke-authenticated',
      host: opts.baseURL,
      options: {
        path: '/io',
        extraHeaders: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      },
      onConnected: () => {
        return client.authenticate();
      },
      onAuthenticated: () => {
        return resolve(client);
      },
      onUnauthenticated: (message) => {
        return reject(new Error(message));
      },
      onError: (error) => {
        return reject(error);
      },
    });
  });
};

/** Connects with no valid token and resolves with the client, every notice received before the disconnect, and its reason. */
const connectRejected = (opts: { baseURL: string }) => {
  return new Promise<{ client: SocketIOClientHelper; notices: string[]; reason: string }>(
    (resolve, reject) => {
      const notices: string[] = [];
      const client: SocketIOClientHelper = new SocketIOClientHelper({
        identifier: 'smoke-rejected',
        host: opts.baseURL,
        options: { path: '/io', extraHeaders: {} },
        onConnected: () => {
          return client.authenticate();
        },
        onAuthenticated: () => {
          return reject(new Error('expected authentication to fail'));
        },
        onUnauthenticated: (message) => {
          notices.push(message);
        },
        onDisconnected: (reason) => {
          return resolve({ client, notices, reason });
        },
        onError: (error) => {
          return reject(error);
        },
      });
    },
  );
};

describe('socket-io-test', () => {
  let application: Application;
  let baseURL = '';
  let apiURL = '';

  beforeAll(async () => {
    if (!redisReachable) {
      return;
    }

    application = new Application({
      scope: 'SmokeTest',
      config: {
        host: HOST,
        port: 0,
        path: { base: '/api', isStrict: false },
        artifacts: AutoArtifacts,
      },
    });
    application.init();
    await application.start();

    baseURL = `http://${HOST}:${application.getServerPort()}`;
    apiURL = `${baseURL}/api`;
  });

  afterAll(async () => {
    if (!redisReachable) {
      return;
    }

    await application.stop();
  });

  test.skipIf(!redisReachable)('GET /health answers', async () => {
    const response = await fetch(`${apiURL}/health`);
    expect(response.status).toBe(200);
  });

  test.skipIf(!redisReachable)(
    'an authenticated client joins the default room and a message round-trips',
    async () => {
      const client = await connectAuthenticated({ baseURL, token: AUTH_TOKEN });

      try {
        const received = new Promise<{ message: string }>((resolve) => {
          client.subscribe({ event: 'chat:message', handler: resolve });
        });

        const response = await fetch(`${apiURL}/chat/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message: 'hello lobby' }),
        });
        expect(response.status).toBe(200);
        const payload = await response.json();
        expect(MessageResponse.parse(payload)).toEqual({
          sent: true,
          room: SocketIOConstants.ROOM_DEFAULT,
        });

        const data = await received;
        expect(data.message).toBe('hello lobby');
      } finally {
        client.shutdown();
      }
    },
  );

  test.skipIf(!redisReachable)(
    'an unauthenticated client receives the unauthenticated notice, then is disconnected',
    async () => {
      const { client, notices, reason } = await connectRejected({ baseURL });

      try {
        expect(notices).toEqual(['Invalid token to authenticate! Please login again!']);
        expect(reason).toBe('io server disconnect');
      } finally {
        client.shutdown();
      }
    },
  );
});
