// Boot test: runs the application's own boot (every binding, every controller injection) without a
// port or a database connection. A datasource added later is skipped unless you name it in `keepDataSources`.
// Components run for real: one that needs Redis, Kafka or S3 goes in `skipComponents`.

import { application } from '#src/application';
import { ApplicationBootAssertion } from '@venizia/ignis/testing';
import { describe, expect, test } from 'bun:test';

describe('{{app}} boot', () => {
  test('boots and mounts its routes', async () => {
    const booted = await ApplicationBootAssertion.assert({ application });

    // The root router has no base path yet: `start()` mounts it under `/api`.
    const response = await booted.getRootRouter().request('/hello');

    expect(response.status).toBe(200);
  });
});
