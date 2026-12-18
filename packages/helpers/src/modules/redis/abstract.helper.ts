import { DurationMultipliers, type IDuration } from '#src/common/constants/duration';
import { Parser } from '#src/modules/parser/index';
import { Value } from '@venizia/ignis-inversion';
import { Execution } from '#src/modules/execution/index';
import { getError } from '#src/modules/error/index';
import { LoggerFactory } from '#src/modules/logger/index';
import { Retry } from '#src/modules/retry/index';
import { BaseHelper } from '#src/modules/base';
import zlib from 'node:zlib';
import { RedisConcurrency, RedisDefaults } from './common/constants.ts';
import { type IRedisHelper } from './common/interfaces.ts';
import { type IRedisHelperCallbacks, type TRedisClient } from './common/types.ts';

/** Registry symbol that marks an instance as a Redis helper; `AbstractRedisHelper.isRedisHelper` tests for it. */
export const REDIS_HELPER_BRAND = Symbol.for('@venizia/ignis-helpers:abstract-redis-helper');

/** Base for the Redis helpers: wraps one ioredis client, logs its lifecycle events and forwards them to the `onInitialized`, `onConnected`, `onReady` and `onError` callbacks. Subclasses build the client. */
export class AbstractRedisHelper<ClientType extends TRedisClient = TRedisClient>
  extends BaseHelper
  implements IRedisHelper
{
  /** Read by {@link AbstractRedisHelper.isRedisHelper}. On the instance, so every subclass instance carries it. */
  readonly [REDIS_HELPER_BRAND] = true;

  client: ClientType;
  readonly name: string;

  /** Brand check, never `instanceof`: two installed copies of this package are two distinct classes, so a helper built by one is rejected by the other. `Symbol.for` is realm-keyed and survives that. A type guard, so it keeps its positional `value`. */
  static isRedisHelper(value: unknown): value is AbstractRedisHelper {
    return typeof value === 'object' && value !== null && REDIS_HELPER_BRAND in value;
  }

  constructor(
    opts: { scope: string; identifier: string; client: ClientType } & IRedisHelperCallbacks,
  ) {
    super({ scope: opts.scope, identifier: opts.identifier });

    this.name = opts.identifier;
    this.client = opts.client;

    const { onInitialized, onConnected, onReady, onError } = opts;
    const emitter = this.client;

    emitter.on('connect', () => {
      this.logger.for('connect').info('Redis CONNECTED | Name: %s', this.name);
      onConnected?.({ name: this.name, helper: this });
    });

    emitter.on('ready', () => {
      this.logger.for('ready').info('Redis READY | Name: %s', this.name);
      onReady?.({ name: this.name, helper: this });
    });

    emitter.on('error', (error: Error) => {
      this.logger.for('error').error('Redis ERROR | Name: %s | Error: %s', this.name, error);
      onError?.({ name: this.name, helper: this, error });
    });

    emitter.on('reconnecting', () => {
      this.logger.for('reconnecting').warn('Redis client RECONNECTING | Name: %s', this.name);
    });

    onInitialized?.({ name: this.name, helper: this });
  }

  /** The port of a node: `fallback` when it is unset or blank, else a whole number from 1 to 65535; `option` names it in the error. */
  protected static readPort(opts: {
    scope: string;
    option: string;
    port: string | number | undefined;
    fallback: number;
  }): number {
    const { scope, option, port, fallback } = opts;

    const refusal = () => {
      return getError({
        message: `[${scope}] ${option} must be a whole number from 1 to 65535 | value: ${String(port)}`,
      });
    };

    const value = Parser.toNumber({
      input: port,
      orElse: ({ result }) => {
        if (result.isMissing) {
          return undefined;
        }

        throw Object.assign(refusal(), { cause: result.error });
      },
    });

    if (value === undefined) {
      return fallback;
    }

    if (!Number.isInteger(value) || value < 1 || value > 65_535) {
      throw refusal();
    }

    return value;
  }

  /** `maxRetry` is `0`, `RedisDefaults.RETRY_FOREVER` or a positive integer; anything else is a typo that would silently change how the client reconnects. */
  protected static assertMaxRetry(opts: { scope: string; name: string; maxRetry: number }) {
    const { scope, name, maxRetry } = opts;

    if (!Number.isInteger(maxRetry) || (maxRetry < 0 && maxRetry !== RedisDefaults.RETRY_FOREVER)) {
      throw getError({
        message: `[${scope}] maxRetry must be 0, ${RedisDefaults.RETRY_FOREVER} (forever) or a positive integer | name: ${name} | value: ${maxRetry}`,
      });
    }
  }

  /** The wait before each reconnect, then `undefined` once `maxRetry` attempts failed: ioredis stops and the helper logs it once. */
  protected static buildRetryStrategy(opts: { scope: string; name: string; maxRetry: number }) {
    const { scope, name, maxRetry } = opts;

    AbstractRedisHelper.assertMaxRetry(opts);

    return (attempt: number) => {
      if (maxRetry !== RedisDefaults.RETRY_FOREVER && attempt > maxRetry) {
        LoggerFactory.getLogger([scope, name])
          .for('retry')
          .error('Redis gave up reconnecting | Name: %s | maxRetry: %d', name, maxRetry);

        return undefined;
      }

      return Retry.delayOf({
        attempt,
        backoff: RedisDefaults.RECONNECT_BACKOFF,
      });
    };
  }

  protected static buildDefaultOpts(opts: { scope: string; name: string; maxRetry: number }) {
    return {
      showFriendlyErrorStack: true,
      maxRetriesPerRequest: null,
      retryStrategy: AbstractRedisHelper.buildRetryStrategy(opts),
    };
  }

  // --- Connection lifecycle (IRedisConnection) ---

  getClient() {
    return this.client;
  }

  duplicateClient(): TRedisClient {
    // ioredis 6 types `duplicate` per client; the `Redis | Cluster` union has no callable signature.
    const duplicable: { duplicate: () => TRedisClient } = this.client;

    return duplicable.duplicate();
  }

  ping() {
    return this.client.ping();
  }

  async connect() {
    // `connect` is the cluster-only step between `connecting` and `ready`: ioredis refuses a second connect() there as well.
    const invalidStatuses: (typeof this.client.status)[] = [
      'ready',
      'reconnecting',
      'connecting',
      'connect',
    ];

    if (invalidStatuses.includes(this.client.status)) {
      this.logger
        .for(this.connect.name)
        .info('status: %s | Invalid redis status to invoke connect', this.client.status);

      return false;
    }

    await this.client.connect();

    return this.client.status === 'ready';
  }

  async disconnect() {
    const invalidStatuses: (typeof this.client.status)[] = ['end', 'close'];

    if (invalidStatuses.includes(this.client.status)) {
      this.logger
        .for(this.disconnect.name)
        .info('status: %s | Invalid redis status to invoke disconnect', this.client.status);

      return false;
    }

    const reply = await this.client.quit();

    return reply === 'OK';
  }

  // --- Key lifecycle + counters (IRedisKey) ---

  exists(opts: { keys: Array<string> }): Promise<number> {
    const { keys } = opts;

    if (!keys.length) {
      return Promise.resolve(0);
    }

    return this.client.exists(...keys);
  }

  async expire(opts: {
    key: string;
    expiresIn: IDuration;
    /** Renamed `expiresIn`: the old key is refused at compile time only. */
    seconds?: never;
  }): Promise<boolean> {
    const { key, expiresIn } = opts;
    const seconds = DurationMultipliers.requireSeconds({
      duration: expiresIn,
      name: 'RedisHelper.expire',
    });
    const result = await this.client.expire(key, seconds);

    return result === 1;
  }

  async expireAt(opts: { key: string; atEpochSeconds: number }): Promise<boolean> {
    const { key, atEpochSeconds } = opts;
    const result = await this.client.expireat(key, atEpochSeconds);

    return result === 1;
  }

  ttl(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.ttl(key);
  }

  async persist(opts: { key: string }): Promise<boolean> {
    const { key } = opts;
    const result = await this.client.persist(key);

    return result === 1;
  }

  incr(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.incr(key);
  }

  decr(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.decr(key);
  }

  incrBy(opts: { key: string; value: number }): Promise<number> {
    const { key, value } = opts;

    return this.client.incrby(key, value);
  }

  decrBy(opts: { key: string; value: number }): Promise<number> {
    const { key, value } = opts;

    return this.client.decrby(key, value);
  }

  // --- Key-value (IRedisKeyValue) ---

  async set<T>(opts: {
    key: string;
    value: T;
    options?: { log?: boolean; expiresIn?: IDuration };
  }): Promise<void> {
    const { key, value, options } = opts;

    const serialized = JSON.stringify(value);

    const expiresInMs =
      options?.expiresIn === undefined
        ? 0
        : DurationMultipliers.requireMilliseconds({
            duration: options.expiresIn,
            name: 'options.expiresIn',
          });

    if (expiresInMs > 0) {
      await this.client.set(key, serialized, 'PX', expiresInMs);
    } else {
      await this.client.set(key, serialized);
    }

    if (!options?.log) {
      return;
    }

    this.logger.for(this.set.name).info('Set key: %s | value: %s', key, serialized);
  }

  get<T>(opts: { key: string; transform: (input: string) => T }): Promise<T | null>;
  get(opts: { key: string; transform?: undefined }): Promise<string | null>;
  async get<T>(opts: {
    key: string;
    transform?: (input: string) => T;
  }): Promise<T | string | null> {
    const { key, transform } = opts;

    const value = await this.client.get(key);

    if (!value) {
      return null;
    }

    return transform ? transform(value) : value;
  }

  del(opts: { keys: Array<string> }): Promise<number> {
    const { keys } = opts;

    if (!keys.length) {
      return Promise.resolve(0);
    }

    return this.client.del(keys);
  }

  getString(opts: { key: string }) {
    return this.get(opts);
  }

  getStrings(opts: { keys: Array<string> }) {
    return this.mGet(opts);
  }

  getObject(opts: { key: string }): Promise<unknown> {
    return this.get<unknown>({
      ...opts,
      transform: (el: string) => {
        return JSON.parse(el);
      },
    });
  }

  getObjects(opts: { keys: Array<string> }): Promise<unknown[]> {
    return this.mGet<unknown>({
      ...opts,
      transform: (el: string) => {
        return JSON.parse(el);
      },
    });
  }

  async mSet<T>(opts: {
    payload: Array<{ key: string; value: T }>;
    options?: { log?: boolean };
  }): Promise<void> {
    const { payload, options } = opts;

    if (!payload.length) {
      return;
    }

    // A plain loop, not spread-in-reduce: `{ ...current, [key]: v }` copies every key already
    // accumulated on EVERY element, which is O(n^2). Measured at 10k keys: 2.2s of blocked event
    // loop, against 1.5ms for this.
    const serialized: Record<string, string> = {};

    for (const { key, value } of payload) {
      serialized[key] = JSON.stringify(value);
    }

    await this.client.mset(serialized);

    if (!options?.log) {
      return;
    }

    this.logger.for(this.mSet.name).info('Payload: %j', serialized);
  }

  mGet<T>(opts: { keys: Array<string>; transform: (input: string) => T }): Promise<(T | null)[]>;
  mGet(opts: { keys: Array<string>; transform?: undefined }): Promise<(string | null)[]>;
  async mGet<T>(opts: {
    keys: Array<string>;
    transform?: (input: string) => T;
  }): Promise<(T | string | null)[]> {
    const { keys, transform } = opts;

    if (!keys.length) {
      return [];
    }

    const values = await this.client.mget(keys);

    if (!values?.length) {
      return [];
    }

    return values.map((el) => {
      return el ? (transform ? transform(el) : el) : null;
    });
  }

  keys(opts: { key: string }): Promise<string[]> {
    const { key } = opts;

    return this.client.keys(key);
  }

  // --- Hash operations (IRedisHash) ---

  async hSet<T extends Record<string, unknown>>(opts: {
    key: string;
    value: T;
    options?: { log?: boolean };
  }): Promise<number> {
    const { key, value, options } = opts;
    const result = await this.client.hset(key, value);

    if (!options?.log) {
      return result;
    }

    this.logger.for(this.hSet.name).info('Result: %j', result);

    return result;
  }

  async hGetAll(opts: { key: string; transform?: <T, R>(input: T) => R }) {
    const { key, transform } = opts;
    const value = await this.client.hgetall(key);

    if (!transform || !value) {
      return value;
    }

    return transform(value);
  }

  hGet(opts: { key: string; field: string }): Promise<string | null> {
    const { key, field } = opts;

    return this.client.hget(key, field);
  }

  hDel(opts: { key: string; fields: Array<string> }): Promise<number> {
    const { key, fields } = opts;

    if (!fields.length) {
      return Promise.resolve(0);
    }

    return this.client.hdel(key, ...fields);
  }

  async hExists(opts: { key: string; field: string }): Promise<boolean> {
    const { key, field } = opts;
    const result = await this.client.hexists(key, field);

    return result === 1;
  }

  hKeys(opts: { key: string }): Promise<string[]> {
    const { key } = opts;

    return this.client.hkeys(key);
  }

  hVals(opts: { key: string }): Promise<string[]> {
    const { key } = opts;

    return this.client.hvals(key);
  }

  hIncrBy(opts: { key: string; field: string; value: number }): Promise<number> {
    const { key, field, value } = opts;

    return this.client.hincrby(key, field, value);
  }

  hLen(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.hlen(key);
  }

  // --- Set operations (IRedisSet) ---

  sAdd(opts: { key: string; members: Array<string | number> }): Promise<number> {
    const { key, members } = opts;

    if (!members.length) {
      return Promise.resolve(0);
    }

    return this.client.sadd(key, ...members);
  }

  sRem(opts: { key: string; members: Array<string | number> }): Promise<number> {
    const { key, members } = opts;

    if (!members.length) {
      return Promise.resolve(0);
    }

    return this.client.srem(key, ...members);
  }

  sMembers(opts: { key: string }): Promise<string[]> {
    const { key } = opts;

    return this.client.smembers(key);
  }

  async sIsMember(opts: { key: string; member: string | number }): Promise<boolean> {
    const { key, member } = opts;
    const result = await this.client.sismember(key, member);

    return result === 1;
  }

  sCard(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.scard(key);
  }

  // --- List operations (IRedisList) ---

  lPush(opts: { key: string; values: Array<string | number> }): Promise<number> {
    const { key, values } = opts;

    if (!values.length) {
      return Promise.resolve(0);
    }

    return this.client.lpush(key, ...values);
  }

  rPush(opts: { key: string; values: Array<string | number> }): Promise<number> {
    const { key, values } = opts;

    if (!values.length) {
      return Promise.resolve(0);
    }

    return this.client.rpush(key, ...values);
  }

  lPop(opts: { key: string }): Promise<string | null> {
    const { key } = opts;

    return this.client.lpop(key);
  }

  rPop(opts: { key: string }): Promise<string | null> {
    const { key } = opts;

    return this.client.rpop(key);
  }

  lRange(opts: { key: string; start: number; stop: number }): Promise<string[]> {
    const { key, start, stop } = opts;

    return this.client.lrange(key, start, stop);
  }

  lLen(opts: { key: string }): Promise<number> {
    const { key } = opts;

    return this.client.llen(key);
  }

  // --- RedisJSON (IRedisJSON) ---

  jSet<T>(opts: { key: string; path: string; value: T }): Promise<string | null> {
    const { key, path, value } = opts;

    return this.reply<string | null>('JSON.SET', [key, path, JSON.stringify(value)]);
  }

  jGet(opts: { key: string; path?: string }): Promise<string | null> {
    const { key, path = '$' } = opts;

    return this.reply<string | null>('JSON.GET', [key, path]);
  }

  jDelete(opts: { key: string; path?: string }): Promise<number> {
    const { key, path = '$' } = opts;

    return this.reply<number>('JSON.DEL', [key, path]);
  }

  jNumberIncreaseBy(opts: { key: string; path: string; value: number }): Promise<string | null> {
    const { key, path, value } = opts;

    return this.reply<string | null>('JSON.NUMINCRBY', [key, path, value]);
  }

  jStringAppend(opts: {
    key: string;
    path: string;
    value: string;
  }): Promise<Array<number | null> | number | null> {
    const { key, path, value } = opts;

    return this.reply<Array<number | null> | number | null>('JSON.STRAPPEND', [
      key,
      path,
      JSON.stringify(value),
    ]);
  }

  jPush<T>(opts: {
    key: string;
    path: string;
    value: T;
  }): Promise<Array<number | null> | number | null> {
    const { key, path, value } = opts;

    return this.reply<Array<number | null> | number | null>('JSON.ARRAPPEND', [
      key,
      path,
      JSON.stringify(value),
    ]);
  }

  jPop(opts: { key: string; path: string }): Promise<unknown> {
    const { key, path } = opts;

    return this.execute('JSON.ARRPOP', [key, path]);
  }

  // --- Raw command (IRedisCommand) ---

  execute(command: string, parameters?: Array<string | number | Buffer>): Promise<unknown> {
    if (!parameters?.length) {
      return this.client.call(command);
    }

    return this.client.call(command, parameters);
  }

  /** The reply of a RedisJSON command, whose shape Redis fixes. */
  private reply<R>(command: string, parameters: Array<string | number | Buffer>): Promise<R> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Redis defines the reply of each RedisJSON command; the client types every raw reply as `unknown`
    return this.execute(command, parameters) as Promise<R>;
  }

  // --- Pub/Sub (IRedisPubSub) ---

  async publish<T>(opts: {
    topics: Array<string>;
    payload: T;
    useCompress?: boolean;
  }): Promise<void> {
    const logger = this.logger.for(this.publish.name);
    const { topics, payload, useCompress = false } = opts;

    const validTopics = topics?.filter((topic) => {
      return !Value.isEmpty({ value: topic });
    });

    if (!validTopics?.length) {
      logger.error('No topic(s) to publish!');

      return;
    }

    if (!payload) {
      logger.error('Invalid payload to publish!');

      return;
    }

    const message = Buffer.from(JSON.stringify(payload));
    const packet = useCompress ? zlib.deflateSync(message) : message;

    // `topics` is caller-supplied, so an unbounded fan-out here is a caller-sized burst on one connection.
    await Execution.withLimit({
      limit: RedisConcurrency.PUBLISH_LIMIT,
      tasks: validTopics.map((topic) => {
        return () => {
          return this.client.publish(topic, packet);
        };
      }),
    });
  }

  subscribe(opts: { topic: string }) {
    const logger = this.logger.for(this.subscribe.name);
    const { topic } = opts;

    if (!topic || Value.isEmpty({ value: topic })) {
      logger.error('No topic to subscribe!');

      return;
    }

    Execution.fireAndForget({
      logger: this.logger,
      scope: this.subscribe.name,
      execution: this.client.subscribe(topic, (error, count) => {
        if (error) {
          logger.error('Failed to subscribe to topic: %s | Error: %s', topic, error);

          return;
        }

        logger.info('Subscribed to %s channel(s). Listening to channel: %s', count, topic);
      }),
    });
  }

  unsubscribe(opts: { topic: string }) {
    const logger = this.logger.for(this.unsubscribe.name);
    const { topic } = opts;

    if (!topic || Value.isEmpty({ value: topic })) {
      logger.error('No topic to unsubscribe!');

      return;
    }

    Execution.fireAndForget({
      logger: this.logger,
      scope: this.unsubscribe.name,
      execution: this.client.unsubscribe(topic, (error, count) => {
        if (error) {
          logger.error('Failed to unsubscribe from topic: %s | Error: %s', topic, error);

          return;
        }

        logger.info('Unsubscribed from %s channel(s).', count);
      }),
    });
  }
}
