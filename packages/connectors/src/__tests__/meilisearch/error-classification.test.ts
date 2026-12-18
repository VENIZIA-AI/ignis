import { describe, expect, test } from 'bun:test';
import { MeilisearchApiError } from 'meilisearch';
import { MeilisearchInternal } from '#src/search/meilisearch/internal/index';

/** Classification runs against the SDK's REAL error shape: `MeilisearchApiError` has NO top-level `code`/`httpStatus` (body off `cause`, status off `response`) and a task failure arrives as the flat `task.error` shape - misreading either turns a by-design 404 into a 503 engine-down. */
const buildAPIError = (opts: { status: number; code: string }): MeilisearchApiError => {
  const { status, code } = opts;

  return new MeilisearchApiError(new Response(null, { status }), {
    message: `boom: ${code}`,
    code,
    type: 'invalid_request',
    link: 'https://www.meilisearch.com/docs/reference/errors/error_codes',
  });
};

/** What `task.error` looks like: the flat error body, not an Error instance. */
const buildTaskError = (code: string) => {
  return { message: `boom: ${code}`, code, type: 'invalid_request', link: '' };
};

describe('MeilisearchInternal - the SDK error shape (MeilisearchApiError)', () => {
  test('a document_not_found API error IS a not-found', () => {
    const error = buildAPIError({ status: 404, code: MeilisearchInternal.DOCUMENT_NOT_FOUND });

    expect(MeilisearchInternal.getErrorCode({ error })).toBe('document_not_found');
    expect(MeilisearchInternal.isNotFoundError({ error })).toBe(true);
  });

  test('an index_not_found API error IS a not-found', () => {
    const error = buildAPIError({ status: 404, code: MeilisearchInternal.INDEX_NOT_FOUND });

    expect(MeilisearchInternal.isNotFoundError({ error })).toBe(true);
  });

  test('any 404 is a not-found even when the code is one we do not name', () => {
    const error = buildAPIError({ status: 404, code: 'some_new_code' });

    expect(MeilisearchInternal.isNotFoundError({ error })).toBe(true);
  });

  test('an index_already_exists API error IS an already-exists', () => {
    const error = buildAPIError({ status: 409, code: MeilisearchInternal.INDEX_ALREADY_EXISTS });

    expect(MeilisearchInternal.isAlreadyExistsError({ error })).toBe(true);
  });

  test('a 500 from the engine is NEITHER - it must stay a dependency failure', () => {
    const error = buildAPIError({ status: 500, code: 'internal' });

    expect(MeilisearchInternal.isNotFoundError({ error })).toBe(false);
    expect(MeilisearchInternal.isAlreadyExistsError({ error })).toBe(false);
  });
});

describe('MeilisearchInternal - the task-failure shape (flat MeilisearchErrorResponse)', () => {
  test('a failed task carrying index_already_exists is recognized', () => {
    const error = buildTaskError(MeilisearchInternal.INDEX_ALREADY_EXISTS);

    expect(MeilisearchInternal.getErrorCode({ error })).toBe('index_already_exists');
    expect(MeilisearchInternal.isAlreadyExistsError({ error })).toBe(true);
  });

  test('a failed task carrying index_not_found is recognized', () => {
    const error = buildTaskError(MeilisearchInternal.INDEX_NOT_FOUND);

    expect(MeilisearchInternal.isNotFoundError({ error })).toBe(true);
  });
});

describe('MeilisearchInternal - non-errors', () => {
  test('null, undefined and a bare string classify as neither', () => {
    const errors = [null, undefined, 'boom', 42];

    for (const error of errors) {
      expect(MeilisearchInternal.isNotFoundError({ error })).toBe(false);
      expect(MeilisearchInternal.isAlreadyExistsError({ error })).toBe(false);
    }
  });
});
