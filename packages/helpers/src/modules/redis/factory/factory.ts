import { type IRedisClusterHelperOptions, RedisClusterHelper } from '../cluster/index.ts';
import { type IRedisSentinelHelperOptions, RedisSentinelHelper } from '../sentinel/index.ts';
import { type IRedisSingleHelperOptions, RedisSingleHelper } from '../single/index.ts';

/** Creates the Redis helper of one topology: `single`, `cluster` or `sentinel`. Each returns its concrete helper type. */
export class RedisHelperFactory {
  static single(opts: IRedisSingleHelperOptions) {
    return new RedisSingleHelper(opts);
  }

  static cluster(opts: IRedisClusterHelperOptions) {
    return new RedisClusterHelper(opts);
  }

  static sentinel(opts: IRedisSentinelHelperOptions) {
    return new RedisSentinelHelper(opts);
  }
}
