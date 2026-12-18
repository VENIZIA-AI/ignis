import { describe, expect, test } from 'bun:test';
import * as inversion from '@venizia/ignis-inversion';
import * as core from '../../core.ts';

describe('the error names the helpers re-export', () => {
  test('are the ones of inversion, from /core', () => {
    expect(core.CoreErrorCodes).toBe(inversion.CoreErrorCodes);
    expect(core.ApplicationError).toBe(inversion.ApplicationError);
  });
});
