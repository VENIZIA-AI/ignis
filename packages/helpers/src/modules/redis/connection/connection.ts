import { DurationMultipliers, DurationUnits, type IDuration } from '#src/common/constants/duration';
import { HTTP } from '#src/common/index';
import { getError } from '#src/modules/error/index';
import { Execution } from '#src/modules/execution/index';
import type { ILogger } from '#src/modules/logger/index';
import type { TRedisClient } from '../common/index.ts';

const REDIS_READY_TIMEOUT: IDuration = { value: 30, unit: DurationUnits.SECOND };

/** Static helpers for working with ioredis clients. */
export class RedisConnection {
  /** Resolves once the client reaches `ready`; rejects on the first client error or when `timeout` elapses. */
  static waitForReady(opts: {
    client: TRedisClient;
    timeout?: IDuration;
    /** Renamed `timeout`: the old key is refused at compile time only. */
    timeoutMs?: never;
  }): Promise<void> {
    const { client, timeout = REDIS_READY_TIMEOUT } = opts;
    const timeoutMs = DurationMultipliers.requireMilliseconds({
      duration: timeout,
      name: 'timeout',
    });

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
