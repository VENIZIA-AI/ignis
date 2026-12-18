import { MeilisearchConnector } from '#src/search/meilisearch/connector/index';
import { describe, expect, test } from 'bun:test';
import { FakeMeilisearchClient } from './fake-client.ts';
import { DurationUnits } from '@venizia/ignis-helpers/common';

describe('MeilisearchConnector - reading every matching document', () => {
  test('a page shorter than asked for skips no document', async () => {
    const client = new FakeMeilisearchClient();
    const connector = new MeilisearchConnector({
      name: 'short-page',
      host: 'http://localhost:7700',
      taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
      client,
    });
    await connector.collection.ensure({ schema: { uid: 'docs', primaryKey: 'id', settings: {} } });
    const all = Array.from({ length: 1500 }, (_, position) => {
      return { id: String(position) };
    });
    const original = client.index.bind(client);

    client.index = (uid: string) => {
      return {
        ...original(uid),
        getDocuments: async (params: unknown) => {
          const offset = Number(Reflect.get(Object(params), 'offset'));

          return { results: all.slice(offset, offset + 900), total: all.length };
        },
      };
    };

    const rows = await connector.document.export({ collection: 'docs' });

    expect(rows).toBe(
      all
        .map((row) => {
          return JSON.stringify(row);
        })
        .join('\n'),
    );
  });

  for (const scenario of [
    { name: 'an empty page ends the read, though the total says more', size: 0, served: 0 },
    { name: 'a page larger than asked for repeats no document', size: 1200, served: 1500 },
  ]) {
    test(scenario.name, async () => {
      const client = new FakeMeilisearchClient();
      const connector = new MeilisearchConnector({
        name: 'page-size',
        host: 'http://localhost:7700',
        taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
        client,
      });
      await connector.collection.ensure({
        schema: { uid: 'docs', primaryKey: 'id', settings: {} },
      });
      const all = Array.from({ length: 1500 }, (_, position) => {
        return { id: String(position) };
      });
      const original = client.index.bind(client);
      let pages = 0;

      client.index = (uid: string) => {
        return {
          ...original(uid),
          getDocuments: async (params: unknown) => {
            pages += 1;

            if (pages > 5) {
              throw new Error('the read does not end');
            }

            const offset = Number(Reflect.get(Object(params), 'offset'));

            return { results: all.slice(offset, offset + scenario.size), total: all.length };
          },
        };
      };

      const rows = await connector.document.export({ collection: 'docs' });

      expect(rows).toBe(
        all
          .slice(0, scenario.served)
          .map((row) => {
            return JSON.stringify(row);
          })
          .join('\n'),
      );
    });
  }
});
