import { MeilisearchConnector } from '#src/search/meilisearch/connector/index';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { FakeMeilisearchClient } from './fake-client.ts';
import { captureRejection } from './test-helpers.ts';

describe('MeilisearchConnector create - a null primary key', () => {
  test('is refused and nothing is written', async () => {
    const connector = new MeilisearchConnector({
      name: 'create-null-id',
      host: 'http://localhost:7700',
      taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
      client: new FakeMeilisearchClient(),
    });
    await connector.collection.ensure({
      schema: { uid: 'documents', primaryKey: 'id', settings: {} },
    });

    const error = await captureRejection(() => {
      return connector.document.create({ collection: 'documents', document: { id: null } });
    });

    expect(error).toMatchObject({ statusCode: 400 });
    const result = await connector.document.count({ collection: 'documents' });
    expect(result).toBe(0);
  });
});
