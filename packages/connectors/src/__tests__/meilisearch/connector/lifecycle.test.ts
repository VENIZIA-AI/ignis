import { MeilisearchConnector } from '#src/search/meilisearch/connector/index';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { FakeMeilisearchClient } from './fake-client.ts';

const buildConnector = (opts?: {
  client?: FakeMeilisearchClient;
}): { client: FakeMeilisearchClient; connector: MeilisearchConnector } => {
  const client = opts?.client ?? new FakeMeilisearchClient();
  const connector = new MeilisearchConnector({
    name: 'meili-lifecycle',
    host: 'http://localhost:7700',
    taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
    client,
  });

  return { client, connector };
};

describe('MeilisearchConnector - getHealth', () => {
  test('resolves { ok: true } when the engine reports available', async () => {
    const { connector } = buildConnector();
    const result = await connector.getHealth();
    expect(result).toEqual({ ok: true });
  });

  test('resolves { ok: false } when status is not available', async () => {
    const client = new FakeMeilisearchClient({ healthStatus: 'maintenance' });
    const { connector } = buildConnector({ client });
    const result = await connector.getHealth();
    expect(result).toEqual({ ok: false });
  });
});
