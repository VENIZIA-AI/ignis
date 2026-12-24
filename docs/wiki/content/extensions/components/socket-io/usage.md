---
title: Socket.IO Component - Usage & Examples
description: Install peer dependencies, wire required and optional bindings, scale Redis, and inject SocketIOServerHelper lazily.
difficulty: intermediate
---

# Usage & Examples

This guide walks through installing peer packages, wiring all Socket.IO bindings in an IGNIS application, scaling Redis, and emitting messages from a service.

## Install peer dependencies

`SocketIOComponent` runs on Bun (`>=1.5`) and requires these optional peer packages:

```bash
bun add @socket.io/bun-engine socket.io @socket.io/redis-adapter @socket.io/redis-emitter ioredis
```

Install `socket.io-client` as well only if your process also connects outbound with `SocketIOClientHelper`.

## Full setup

Bind `REDIS_CONNECTION`, `AUTHENTICATE_HANDLER`, and any optional bindings before calling `this.component(SocketIOComponent)`. Disconnect your own parent `RedisSingleHelper` in a post-stop hook; the component shuts down `SocketIOServerHelper` and its three duplicated Redis clients automatically on `stop()`.

```typescript
import { BaseApplication } from '@venizia/ignis';
import { AppEnvs, Parser, RedisSingleHelper, type TValueOrPromise } from '@venizia/ignis-helpers';
import type {
  TSocketIOAuthenticateFn,
  TSocketIOClientConnectedFn,
  TSocketIOValidateRoomFn,
} from '@venizia/ignis-helpers/socket-io';
import { SocketIOBindingKeys, SocketIOComponent } from '@venizia/ignis/socket-io';

const verifySessionToken = async (opts: { header?: string }): Promise<boolean> => {
  const { header } = opts;

  if (!header?.startsWith('Bearer ')) {
    return false;
  }

  // Replace with your JWT verification or current database session check
  const token = header.slice('Bearer '.length);
  const expected = AppEnvs.getRequired('APP_ENV_SOCKET_TOKEN');

  return token === expected;
};

export class Application extends BaseApplication {
  private redisHelper?: RedisSingleHelper;

  override preConfigure(): TValueOrPromise<void> {
    this.setupSocketIO();
  }

  private setupSocketIO(): void {
    const logger = this.logger.for(this.setupSocketIO.name);

    this.redisHelper = new RedisSingleHelper({
      name: 'socket-io-redis',
      host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => {
          return Parser.toNumber({ input: raw });
        },
        defaultValue: 6379,
      }),
      password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
      autoConnect: false,
    });
    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(this.redisHelper);

    this.bind({ key: SocketIOBindingKeys.SERVER_OPTIONS }).toValue({
      identifier: 'app-socket-server',
      path: '/io',
      cors: {
        origin: ['https://myapp.example.com'],
        methods: ['GET', 'POST'],
        credentials: true,
      },
    });

    const authenticateFn: TSocketIOAuthenticateFn = async (handshake) => {
      return verifySessionToken({ header: handshake.headers.authorization });
    };
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    const validateRoomFn: TSocketIOValidateRoomFn = (opts) => {
      return opts.rooms.filter((room) => {
        return room.startsWith('public-');
      });
    };
    this.bind({ key: SocketIOBindingKeys.VALIDATE_ROOM_HANDLER }).toValue(validateRoomFn);

    const clientConnectedFn: TSocketIOClientConnectedFn = (opts) => {
      logger.info('Client authenticated | socketId: %s', opts.socket.id);
    };
    this.bind({ key: SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER }).toValue(clientConnectedFn);

    this.component(SocketIOComponent);

    this.registerPostStopHook({
      identifier: 'socket-io-redis-disconnect',
      hook: async () => {
        await this.redisHelper?.disconnect();
      },
    });
  }
}
```

- **Restrict CORS in production.** Omitting `SERVER_OPTIONS` leaves `cors.origin: '*'`. Because `SERVER_OPTIONS` is shallow-merged, include `methods` and `credentials` whenever you override `cors`.
- **Keep `autoConnect: false`.** Duplicated clients inherit `lazyConnect` from the parent and are connected together by `configure()`.
- **Verify current auth state in `authenticateFn` and `validateRoomFn`.** Never accept a request solely because a header is non-empty, and check room access against current permissions before returning allowed room names.

## Redis connection alternatives

Inside `preConfigure()`, swap `RedisSingleHelper` for `RedisClusterHelper` or `RedisSentinelHelper`. All three satisfy `IRedisHelper` and work with `SocketIOBindingKeys.REDIS_CONNECTION`:

```typescript
import { AppEnvs, RedisClusterHelper } from '@venizia/ignis-helpers';
import { SocketIOBindingKeys } from '@venizia/ignis/socket-io';

const redisCluster = new RedisClusterHelper({
  name: 'socket-io-redis-cluster',
  nodes: [
    { host: 'redis-node-1', port: 6379 },
    { host: 'redis-node-2', port: 6380 },
    { host: 'redis-node-3', port: 6381 },
  ],
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
  autoConnect: false,
});

this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(redisCluster);
```

## Inject the helper in a service or controller

`SocketIOServerHelper` is bound to `SOCKET_IO_INSTANCE` after `start()` runs, which happens after the DI container constructs your services and controllers. Inject `CoreBindings.APPLICATION_INSTANCE` and resolve `SOCKET_IO_INSTANCE` lazily through a getter:

```typescript
import { BaseApplication, BaseService, CoreBindings, inject } from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';
import type { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';
import { SocketIOBindingKeys } from '@venizia/ignis/socket-io';

export class NotificationService extends BaseService {
  private _io: SocketIOServerHelper | null = null;

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private application: BaseApplication,
  ) {
    super({ scope: NotificationService.name });
  }

  private get io(): SocketIOServerHelper {
    this._io ??=
      this.application.get({
        key: SocketIOBindingKeys.SOCKET_IO_INSTANCE,
        isOptional: true,
      }) ?? null;

    if (!this._io) {
      throw getError({ message: '[NotificationService] SocketIO is not initialized yet' });
    }

    return this._io;
  }

  notifyUser(opts: { userId: string; message: string }): void {
    this.io.send({
      destination: `user:${opts.userId}`,
      payload: {
        topic: 'notification',
        data: { message: opts.message, time: new Date().toISOString() },
      },
    });
  }

  notifyRoom(opts: { room: string; message: string }): void {
    this.io.send({
      destination: opts.room,
      payload: { topic: 'room:update', data: { message: opts.message } },
    });
  }

  broadcastAnnouncement(opts: { message: string }): void {
    this.io.send({
      payload: { topic: 'system:announcement', data: { message: opts.message } },
    });
  }
}
```

`send()` always emits through the Redis emitter, so it reaches clients connected to any server instance. Omitting `destination` broadcasts only to authenticated sockets (`io-authenticated`).

### Reach one user

A socket joins only its own id, `io-authenticated` and the default rooms. Nothing links it to a user, so a message sent to a bare user id reaches nobody and logs no error. Join the socket to a room of its user in `CLIENT_CONNECTED_HANDLER`:

```typescript
// Your own session lookup: the user of a token, or null.
declare function findSessionUser(opts: { header?: string }): Promise<{ id: string } | null>;

const clientConnectedFn: TSocketIOClientConnectedFn = async (opts) => {
  // Your own lookup, from the same token that authenticateFn accepted
  const user = await findSessionUser({ header: opts.socket.handshake.headers.authorization });

  if (user) {
    await opts.socket.join(`user:${user.id}`);
  }
};
```

> [!WARNING] Never let a client ask for a user room
> `VALIDATE_ROOM_HANDLER` must refuse names that start with `user:`. A client that may join `user:42` reads the messages of user 42.

## Connect a client

To connect to your Socket.IO server from a Bun service, test, or browser bundle, use `SocketIOClientHelper` from `@venizia/ignis-helpers/socket-io` (or `@venizia/ignis-helpers/socket-io/client` for browsers). See the [Socket.IO Helper guide](/extensions/helpers/socket-io/) for setup, authentication, subscriptions, and room management.

## See also

- [Overview](./) - minimal setup and core concepts
- [Component Reference](./api) - binding keys, default options, lifecycle hooks, and Bun routing
- [Error Reference](./errors) - component error messages and troubleshooting
