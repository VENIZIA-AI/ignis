import * as coreBarrel from '#src/core';
import * as rootBarrel from '#src/index';
import { describe, expect, test } from 'bun:test';

/** Consumers name the definition through the kernel's `RequestErrors`; a second public name for it would be two answers to one question. */
describe('the malformed-body catalog', () => {
  test('the root barrel carries RequestReader, not RequestBodyErrors', () => {
    expect(Object.keys(rootBarrel)).not.toContain('RequestBodyErrors');
    expect(rootBarrel.RequestReader).toBe(coreBarrel.RequestReader);
  });

  test('/core still carries it, for the kernel', () => {
    expect(coreBarrel.RequestBodyErrors.BODY_MALFORMED.message.code).toBe(
      'core.request.body_malformed',
    );
  });
});
