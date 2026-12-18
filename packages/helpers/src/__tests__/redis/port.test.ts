import {
  RedisClusterHelper,
  RedisSentinelHelper,
  RedisSingleHelper,
} from '#src/modules/redis/index';
import { describe, expect, test } from 'bun:test';

const HELPERS = [
  {
    title: 'single',
    option: 'port',
    fallback: 6379,
    open: (port: string | number | undefined) => {
      const helper = new RedisSingleHelper({
        name: 'p',
        host: '127.0.0.1',
        port,
        autoConnect: false,
      });
      const answer = helper.getClient().options.port;
      helper.getClient().disconnect();

      return answer;
    },
  },
  {
    title: 'cluster',
    option: 'nodes[0].port',
    fallback: 6379,
    open: (port: string | number | undefined) => {
      const helper = new RedisClusterHelper({
        name: 'p',
        nodes: [{ host: '127.0.0.1', port }],
        clusterOptions: { lazyConnect: true },
      });
      const nodes: unknown = Reflect.get(helper.getClient(), 'startupNodes');
      helper.getClient().disconnect();

      return Reflect.get(Object(Reflect.get(Object(nodes), 0)), 'port');
    },
  },
  {
    title: 'sentinel',
    option: 'sentinel.nodes[0].port',
    fallback: 26379,
    open: (port: string | number | undefined) => {
      const helper = new RedisSentinelHelper({
        name: 'p',
        sentinel: { masterName: 'm', nodes: [{ host: '127.0.0.1', port }] },
        autoConnect: false,
      });
      const nodes: unknown = helper.getClient().options.sentinels;
      helper.getClient().disconnect();

      return Reflect.get(Object(Reflect.get(Object(nodes), 0)), 'port');
    },
  },
];

describe('the port of a Redis helper', () => {
  for (const { title, option, fallback, open } of HELPERS) {
    test(`${title}: unset and blank take the default`, () => {
      expect([undefined, '', '   '].map(open)).toEqual([fallback, fallback, fallback]);
    });

    test(`${title}: a whole number from 1 to 65535 is the port`, () => {
      expect(['1', ' 6380 ', 65_535].map(open)).toEqual([1, 6380, 65_535]);
    });

    test(`${title}: text that is no number keeps the read's error as the cause`, () => {
      expect(() => {
        return open('abc');
      }).toThrow(
        expect.objectContaining({
          cause: expect.objectContaining({ message: '[toNumber] "abc" is not a number' }),
        }),
      );
    });

    for (const port of ['abc', '6379.5', 6379.5, 0, '0', -1, 65_536, 70_000, Number.NaN]) {
      test(`${title}: ${JSON.stringify(port)} is refused, naming the option`, () => {
        expect(() => {
          return open(port);
        }).toThrow(`${option} must be a whole number from 1 to 65535`);
      });
    }
  }
});
