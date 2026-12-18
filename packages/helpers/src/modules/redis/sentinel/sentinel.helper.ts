import { getError } from '#src/modules/error/index';
import { Modular } from '#src/modules/modular/index';
import type { Redis } from 'ioredis';
import { AbstractRedisHelper } from '../abstract.helper.ts';
import { RedisDefaults } from './../common/index.ts';
import { RedisSentinelDefaults, RedisSentinelRoles } from './constants.ts';
import type { IRedisSentinelHelperOptions } from './types.ts';

/** Redis helper for a master and replicas behind Sentinel. `redisOptions` overrides the helper defaults; the first-class fields override `redisOptions`. */
export class RedisSentinelHelper extends AbstractRedisHelper<Redis> {
  constructor(opts: IRedisSentinelHelperOptions) {
    const {
      name,
      sentinel,
      username,
      password,
      database = 0,
      autoConnect = true,
      maxRetry = RedisDefaults.MAX_RETRY,
      redisOptions = {},
    } = opts;

    // A JavaScript caller (or a config read from a file) may still pass the old shape, `masterName` and `sentinels` at the top level.
    if (!Array.isArray(sentinel?.nodes) || sentinel.nodes.length === 0) {
      throw getError({
        message: `[${RedisSentinelHelper.name}] sentinel.nodes is required | pass sentinel: { masterName, nodes }`,
      });
    }

    const normalizedSentinels = sentinel.nodes.map((node, index) => {
      return {
        host: node.host,
        port: AbstractRedisHelper.readPort({
          scope: RedisSentinelHelper.name,
          option: `sentinel.nodes[${index}].port`,
          port: node.port,
          fallback: RedisSentinelDefaults.PORT,
        }),
      };
    });

    const ioredis =
      opts.module ?? Modular.loadSync<typeof import('ioredis')>({ module: 'ioredis' });

    super({
      ...opts,
      scope: RedisSentinelHelper.name,
      identifier: name,
      // Precedence (low -> high): framework defaults, the redisOptions escape hatch, then first-class fields. An auth field left unset falls back to `redisOptions`, so an undefined first-class field never clobbers it.
      client: new ioredis.Redis({
        ...AbstractRedisHelper.buildDefaultOpts({
          scope: RedisSentinelHelper.name,
          name,
          maxRetry,
        }),
        ...redisOptions,
        sentinels: normalizedSentinels,
        name: sentinel.masterName,
        role: sentinel.role ?? RedisSentinelRoles.MASTER,
        db: database,
        lazyConnect: !autoConnect,
        username: username ?? redisOptions.username,
        password: password ?? redisOptions.password,
        sentinelUsername: sentinel.username ?? redisOptions.sentinelUsername,
        sentinelPassword: sentinel.password ?? redisOptions.sentinelPassword,
      }),
    });
  }
}
