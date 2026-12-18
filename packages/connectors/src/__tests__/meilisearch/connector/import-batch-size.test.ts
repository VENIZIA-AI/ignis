import { MeilisearchConnector } from '#src/search/meilisearch/connector/index';
import { describe, expect, test } from 'bun:test';
import { FakeMeilisearchClient } from './fake-client.ts';
import { DurationUnits } from '@venizia/ignis-helpers/common';

describe('MeilisearchConnector.importDocuments - a batch size that is not positive', () => {
  for (const batchSize of [0, -1, Number.NaN, 0.1]) {
    test(`${batchSize} imports in batches of the default size`, async () => {
      const client = new FakeMeilisearchClient();
      const connector = new MeilisearchConnector({
        name: 'batch-size',
        host: 'http://localhost:7700',
        taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
        client,
      });
      await connector.collection.ensure({
        schema: { uid: 'docs', primaryKey: 'id', settings: {} },
      });

      // Stops a loop that does not advance: without it a regression hangs the run.
      const original = client.index.bind(client);
      const batches: number[] = [];

      client.index = (uid: string) => {
        const index = original(uid);

        return {
          ...index,
          addDocuments: async (documents: unknown[]) => {
            batches.push(documents.length);

            if (batches.length > 3) {
              throw new Error('the batches do not advance');
            }

            return index.addDocuments(documents);
          },
        };
      };

      await connector.document.import({
        collection: 'docs',
        documents: Array.from({ length: 1001 }, (_, position) => {
          return { id: String(position) };
        }),
        batchSize,
      });

      expect(batches).toStrictEqual([1000, 1]);
    });
  }
});
