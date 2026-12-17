import { beforeEach, describe, expect, test } from 'bun:test';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import type { ISearchConnector } from '@/search/core';

interface IConformanceDocument extends Record<string, unknown> {
  id: string;
  title: string;
  score: number;
}

/** Every search connector must satisfy this suite against an in-memory fake of its own client, asserting the NEUTRAL contract only, never an engine's wire shape - a seam only one engine can satisfy is not a seam. */
export const runConnectorConformance = (opts: {
  engine: string;
  build: () => Promise<{ connector: ISearchConnector; collection: string }>;
  /** A connector wired to a client whose health probe rejects - proves getHealth()/ping() degrade to `{ ok: false }`/`false` rather than throwing. Required so every engine that joins this suite inherits the guarantee. */
  buildWithFailingHealth: () => Promise<{ connector: ISearchConnector }>;
  /** A connector wired to a client whose existence check rejects with a non-not-found error - proves `collection.exists()` surfaces the failure rather than reporting absence. Required so every engine that joins this suite inherits the guarantee. */
  buildWithFailingExistenceCheck: () => Promise<{ connector: ISearchConnector }>;
  /** `score > 0` in each engine's own filter grammar - the one thing the suite cannot write itself. */
  filters: { allPositiveScores: string; scoreAboveOne: string };
}): void => {
  const { engine, build, buildWithFailingHealth, buildWithFailingExistenceCheck, filters } = opts;

  describe(`ISearchConnector conformance - ${engine}`, () => {
    let connector: ISearchConnector;
    let collection: string;

    const seed = async (documents: IConformanceDocument[]): Promise<void> => {
      for (const document of documents) {
        await connector.document.create<IConformanceDocument>({ collection, document });
      }
    };

    beforeEach(async () => {
      const built = await build();
      connector = built.connector;
      collection = built.collection;
    });

    test('ping() reports healthy', async () => {
      const result = await connector.ping();
      expect(result).toBe(true);
    });

    test('getHealth() resolves { ok: false } instead of throwing when the probe fails', async () => {
      const { connector: unhealthy } = await buildWithFailingHealth();
      const result = await unhealthy.getHealth();
      expect(result).toEqual({ ok: false });
    });

    test('ping() returns false instead of throwing when the probe fails', async () => {
      const { connector: unhealthy } = await buildWithFailingHealth();
      const result = await unhealthy.ping();
      expect(result).toBe(false);
    });

    test('collection.exists() distinguishes present from absent', async () => {
      const result = await connector.collection.exists({ name: collection });
      expect(result).toBe(true);
      const result2 = await connector.collection.exists({ name: 'no-such-collection' });
      expect(result2).toBe(false);
    });

    // A false here triggers a write (ensureCollection creates on absence), so a transient
    // infrastructure failure must never be reported as absence - it has to surface.
    test('collection.exists() surfaces a genuine failure rather than reporting absence', async () => {
      const { connector: broken } = await buildWithFailingExistenceCheck();

      await RejectionUtility.expectRejection({
        task: broken.collection.exists({ name: collection }),
        message: /temporarily unavailable/i,
      });
    });

    test('create() then get() round-trips a document', async () => {
      await seed([{ id: '1', title: 'alpha', score: 1 }]);

      const found = await connector.document.get<IConformanceDocument>({ collection, id: '1' });
      expect(found.title).toBe('alpha');
    });

    test('create() resolves only once the document is retrievable', async () => {
      await seed([{ id: '2', title: 'beta', score: 2 }]);

      // No sleep, no retry: an asynchronous engine must have awaited its own task before resolving.
      const found = await connector.document.get<IConformanceDocument>({ collection, id: '2' });
      expect(found.id).toBe('2');
    });

    test('update() merges rather than replaces', async () => {
      await seed([{ id: '3', title: 'gamma', score: 3 }]);

      await connector.document.update<IConformanceDocument>({
        collection,
        id: '3',
        document: { title: 'gamma-2' },
      });

      const found = await connector.document.get<IConformanceDocument>({ collection, id: '3' });
      expect(found.title).toBe('gamma-2');
      expect(found.score).toBe(3);
    });

    test('count() is exact, with and without a filter', async () => {
      await seed([
        { id: '1', title: 't-1', score: 1 },
        { id: '2', title: 't-2', score: 2 },
        { id: '3', title: 't-3', score: 3 },
      ]);

      const result = await connector.document.count({ collection });
      expect(result).toBe(3);
      const result2 = await connector.document.count({
        collection,
        filterBy: filters.scoreAboveOne,
      });
      expect(result2).toBe(2);
    });

    test('updateBy() patches every matching document and leaves the rest alone', async () => {
      await seed([
        { id: '1', title: 'old', score: 1 },
        { id: '2', title: 'old', score: 2 },
        { id: '3', title: 'old', score: 3 },
      ]);

      const result = await connector.document.updateBy<IConformanceDocument>({
        collection,
        document: { title: 'new' },
        filterBy: filters.scoreAboveOne,
      });

      expect(result.updatedCount).toBe(2);

      const patched = await connector.document.get<IConformanceDocument>({ collection, id: '2' });
      expect(patched.title).toBe('new');

      const untouched = await connector.document.get<IConformanceDocument>({ collection, id: '1' });
      expect(untouched.title).toBe('old');
    });

    test('deleteBy() removes matching documents and returns the count', async () => {
      await seed([
        { id: '1', title: 'a', score: 5 },
        { id: '2', title: 'b', score: 6 },
      ]);

      const result = await connector.document.deleteBy({
        collection,
        filterBy: filters.allPositiveScores,
      });
      expect(result).toBe(2);
      const result2 = await connector.document.count({ collection });
      expect(result2).toBe(0);
    });

    test('deleteBy() empties the collection', async () => {
      await seed([{ id: '1', title: 'a', score: 1 }]);

      await connector.document.deleteAll({ collection });
      const result = await connector.document.count({ collection });
      expect(result).toBe(0);
    });

    test('delete() removes one document', async () => {
      await seed([{ id: '1', title: 'a', score: 1 }]);

      const result = await connector.document.delete({ collection, id: '1' });
      expect(result).toBe(true);
      const result2 = await connector.document.count({ collection });
      expect(result2).toBe(0);
    });

    test('import() reports success and failure counts', async () => {
      const result = await connector.document.import<IConformanceDocument>({
        collection,
        documents: [
          { id: '1', title: 'a', score: 1 },
          { id: '2', title: 'b', score: 2 },
        ],
      });

      expect(result.count.success).toBe(2);
      expect(result.count.fail).toBe(0);
      const result2 = await connector.document.count({ collection });
      expect(result2).toBe(2);
    });

    test('create() rejects a duplicate id; upsert() replaces', async () => {
      await seed([{ id: '1', title: 'first', score: 1 }]);

      let caught: unknown;

      try {
        await connector.document.create<IConformanceDocument>({
          collection,
          document: { id: '1', title: 'second', score: 2 },
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeDefined();
      const result = await connector.document.get<IConformanceDocument>({ collection, id: '1' });
      expect(result.title).toBe('first');

      // upsert is the explicit last-write-wins verb.
      await connector.document.upsert<IConformanceDocument>({
        collection,
        document: { id: '1', title: 'second', score: 2 },
      });
      const result2 = await connector.document.get<IConformanceDocument>({ collection, id: '1' });
      expect(result2.title).toBe('second');
    });

    test('create with duplicate id throws 409 already_exists', async () => {
      await seed([{ id: '1', title: 'first', score: 1 }]);

      let caught: unknown;

      try {
        await connector.document.create<IConformanceDocument>({
          collection,
          document: { id: '1', title: 'second', score: 2 },
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ApplicationError);
      expect((caught as ApplicationError).statusCode).toBe(409);
      expect((caught as ApplicationError).normalized.code).toBe(
        'core.search_engine.already_exists',
      );
    });

    test('export() returns every document, not just the first page', async () => {
      // Larger than any engine's internal fetch page size, so a single-fetch export truncates.
      const documents = Array.from({ length: 1200 }, (_, index) => {
        return {
          id: String(index),
          title: `t-${index}`,
          score: 1,
        };
      });

      await connector.document.import<IConformanceDocument>({ collection, documents });

      const exported = await connector.document.export({ collection });
      const lines = exported.split('\n').filter((line) => {
        return line.length > 0;
      });

      expect(lines).toHaveLength(1200);
    });

    test('search hits preserve every stored document field', async () => {
      await seed([{ id: '1', title: 'alpha', score: 1 }]);

      const result = await connector.search<IConformanceDocument>({
        collection,
        params: { q: '*' },
      });

      // Engines attach response metadata to a hit; none of it may displace a stored field.
      expect(result.hits?.[0]?.document).toEqual({ id: '1', title: 'alpha', score: 1 });
    });

    test('search() returns the neutral envelope with isFoundExact set', async () => {
      await seed([{ id: '1', title: 'alpha', score: 1 }]);

      const result = await connector.search<IConformanceDocument>({
        collection,
        params: { q: '*' },
      });

      expect(typeof result.found).toBe('number');
      expect(typeof result.isFoundExact).toBe('boolean');
      expect(result.hits?.[0]?.document.id).toBe('1');
    });

    test('getting a missing document raises a not-found error', async () => {
      let caught: unknown;

      try {
        await connector.document.get({ collection, id: 'missing' });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeDefined();
    });
  });
};
