import type { IMeilisearchClientLike } from '@/search/meilisearch/common';
import { MeilisearchConnector } from '@/search/meilisearch/connector';
import { describe, expect, spyOn, test } from 'bun:test';
import { FakeMeilisearchClient } from './fake-client';
import { captureRejection } from './test-helpers';

describe('MeilisearchConnector.deleteByFilter - a finished task with no count', () => {
  test('says what is missing, though the polled task carries no taskUid', async () => {
    const client: IMeilisearchClientLike = new FakeMeilisearchClient();
    const connector = new MeilisearchConnector({
      name: 'task-id',
      host: 'http://localhost:7700',
      taskIntervalMs: 1,
      client,
    });
    await connector.collection.ensure({ schema: { uid: 'docs', primaryKey: 'id', settings: {} } });
    // The SDK's `getTask` names the id `uid`.
    spyOn(client, 'getTask').mockResolvedValue({ status: 'succeeded', details: {} });

    const error = await captureRejection(() => {
      return connector.document.deleteBy({ collection: 'docs', filterBy: 'id = 1' });
    });

    expect(String(error)).toContain('reported no deletedDocuments count | collection: docs');
    expect(String(error)).not.toContain('undefined');
  });
});
