import { describe, expect, test } from 'bun:test';
import { makeHelper } from './fake-client.ts';

describe('TypesenseConnector.importDocuments - a batch size less than 1', () => {
  for (const batchSize of [0, -1, Number.NaN, 0.1]) {
    test(`${batchSize} imports in batches of the default size`, async () => {
      const { helper, fake } = makeHelper();

      await helper.importDocuments({
        collection: 'products',
        documents: Array.from({ length: 101 }, (_, position) => {
          return { id: String(position) };
        }),
        batchSize,
      });

      const sizes = fake.calls
        .filter((call) => {
          return call.op === 'documents.import';
        })
        .map((call) => {
          return Array.isArray(call.args[1]) ? call.args[1].length : call.args[1];
        });

      expect(sizes).toStrictEqual([100, 1]);
    });
  }
});
