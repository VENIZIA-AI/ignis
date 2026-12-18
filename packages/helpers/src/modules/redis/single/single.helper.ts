import { Modular } from '#src/modules/modular/index';
import type { Redis } from 'ioredis';
import { AbstractRedisHelper } from '../abstract.helper.ts';
import { RedisDefaults } from './../common/index.ts';
import type { IRedisSingleHelperOptions } from './types.ts';

/** Redis helper over one ioredis `Redis` client connected to a single node. */
export class RedisSingleHelper extends AbstractRedisHelper<Redis> {
  constructor(opts: IRedisSingleHelperOptions) {
    const {
      name,
      host,
      port,
      username,
      password,
      database = 0,
      autoConnect = true,
      maxRetry = RedisDefaults.MAX_RETRY,
    } = opts;

    // Optional peer, loaded when a client is built: an app with no Redis installs no ioredis.
    const ioredis =
      opts.module ?? Modular.loadSync<typeof import('ioredis')>({ module: 'ioredis' });

    super({
      ...opts,
      scope: RedisSingleHelper.name,
      identifier: name,
      client: new ioredis.Redis({
        name,
        host,
        port: AbstractRedisHelper.readPort({
          scope: RedisSingleHelper.name,
          option: 'port',
          port,
          fallback: RedisDefaults.PORT,
        }),
        username,
        password,
        db: database,
        lazyConnect: !autoConnect,
        ...AbstractRedisHelper.buildDefaultOpts({ scope: RedisSingleHelper.name, name, maxRetry }),
      }),
    });
  }
}
