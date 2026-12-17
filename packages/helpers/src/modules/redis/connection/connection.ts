import { HTTP } from '@/common';
import { getError } from '@/modules/error';
import type { ILogger } from '@/modules/logger';
import { Execution } from '@/modules/execution';
import type { TRedisClient } from '../common';

const REDIS_READY_TIMEOUT = 30_000;

/** Static helpers for working with ioredis clients. */
export class RedisConnection {
  /** Resolves once the client reaches `ready`; rejects on the first client error or when `timeoutMs` elapses. */
  static waitForReady(opts: { client: TRedisClient; timeoutMs?: number }): Promise<void> {
    const { client, timeoutMs = REDIS_READY_TIMEOUT } = opts;

    return new Promise<void>((resolve, reject) => {
      if (client.status === 'ready') {
        resolve();

        return;
      }

      const emitter = client;

      /** Run by every terminal branch: clients are long-lived and re-`configure()`d, so an unbound listener leaks (EventEmitter warns) and could fire on an already-settled promise. */
      const cleanups: Array<() => void> = [];

      const detach = () => {
        for (const cleanup of cleanups) {
          cleanup();
        }
      };

      const onReady = () => {
        detach();
        resolve();
      };

      const onError = (error: Error) => {
        detach();
        reject(error);
      };

      const timer = setTimeout(() => {
        detach();
        reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `Redis client did not become ready within ${timeoutMs}ms (status: ${client.status})`,
          }),
        );
      }, timeoutMs);

      cleanups.push(
        () => {
          return clearTimeout(timer);
        },
        () => {
          return emitter.removeListener('ready', onReady);
        },
        () => {
          return emitter.removeListener('error', onError);
        },
      );

      emitter.once('ready', onReady);
      emitter.once('error', onError);
    });
  }

  /** Kicks off connection for clients still parked in `wait` - duplicated clients inherit `lazyConnect` from their parent and never dial on their own. */
  static ensureConnecting(opts: {
    clients: TRedisClient[];
    logger?: ILogger;
    scope: string;
  }): void {
    const { clients, logger, scope } = opts;

    for (const client of clients) {
      if (client.status !== 'wait') {
        continue;
      }

      Execution.fireAndForget({ logger, scope, execution: client.connect() });
    }
  }
}
