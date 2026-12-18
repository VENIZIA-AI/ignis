import { Modular } from '#src/modules/modular/index';
import type { Cluster, ClusterOptions } from 'ioredis';
import { AbstractRedisHelper } from '../abstract.helper.ts';
import { RedisDefaults } from './../common/index.ts';
import type { IRedisClusterHelperOptions } from './types.ts';

/** Redis helper over an ioredis `Cluster`. `autoConnect: false` creates the client with `lazyConnect`; `clusterOptions` is applied last and overrides the defaults. */
export class RedisClusterHelper extends AbstractRedisHelper<Cluster> {
  private startupNodes: Array<{ host: string; port: number }>;
  private clusterOpts: ClusterOptions;
  private ioredis: typeof import('ioredis');

  constructor(opts: IRedisClusterHelperOptions) {
    const { autoConnect = true, maxRetry = RedisDefaults.MAX_RETRY } = opts;

    const startupNodes = opts.nodes.map((node, index) => {
      return {
        host: node.host,
        port: AbstractRedisHelper.readPort({
          scope: RedisClusterHelper.name,
          option: `nodes[${index}].port`,
          port: node.port,
          fallback: RedisDefaults.PORT,
        }),
      };
    });

    // Precedence (low -> high): the framework defaults, then `clusterOptions` verbatim. The raw
    // hatch stays the last word, because a caller already threading `lazyConnect` through it must
    // keep the timing it has today. `enableOfflineQueue` is stated rather than inherited from
    // ioredis, so the queue a cluster needs between bind and connect cannot go missing on an
    // ioredis default change. `maxRetriesPerRequest: null` is what a BullMQ worker needs; the
    // cluster-level `clusterRetryStrategy` reconnects with the same backoff as the other modes.
    const clusterOpts: ClusterOptions = {
      enableOfflineQueue: true,
      lazyConnect: !autoConnect,
      clusterRetryStrategy: AbstractRedisHelper.buildRetryStrategy({
        scope: RedisClusterHelper.name,
        name: opts.name,
        maxRetry,
      }),
      ...opts.clusterOptions,
      // Merged, not replaced: TLS and the like live in `redisOptions`, and an app that sets them must keep what BullMQ needs. An explicit `maxRetriesPerRequest` still wins.
      redisOptions: { maxRetriesPerRequest: null, ...opts.clusterOptions?.redisOptions },
    };

    // ioredis applies a per-node password to the startup nodes only; nodes found later are built
    // from host:port and `redisOptions`. So the credentials go in `redisOptions`, where every node
    // gets them. The rule is the Sentinel helper's: a first-class credential that is given wins,
    // and `redisOptions` only fills what is unset. (The other cluster knobs keep `clusterOptions`
    // as the last word, because callers already thread timing through it.)
    clusterOpts.redisOptions ??= {};
    clusterOpts.redisOptions.username = opts.username ?? clusterOpts.redisOptions.username;
    clusterOpts.redisOptions.password = opts.password ?? clusterOpts.redisOptions.password;

    const ioredis =
      opts.module ?? Modular.loadSync<typeof import('ioredis')>({ module: 'ioredis' });

    super({
      ...opts,
      scope: RedisClusterHelper.name,
      identifier: opts.name,
      client: new ioredis.Cluster(startupNodes, clusterOpts),
    });

    this.startupNodes = startupNodes;
    this.clusterOpts = clusterOpts;
    this.ioredis = ioredis;
  }

  override duplicateClient(): Cluster {
    return new this.ioredis.Cluster(this.startupNodes, this.clusterOpts);
  }
}
