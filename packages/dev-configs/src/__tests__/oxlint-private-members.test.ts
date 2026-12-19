import { describe, expect, test } from 'bun:test';
import { BaseLintConfig } from '../linters';

/**
 * oxlint 1.98 extended `no-unused-private-class-members` from `#private` to the TypeScript `private` modifier and
 * reports members that are used: a call through `Runner.getInstance().run()`, a read through a local alias, a read
 * through `target.values` in a Proxy handler (oxc #31360, #31547, #31538). `tsc` with `noUnusedLocals` already
 * reports an unused private member, with type analysis, so the preset leaves the rule off until those issues close.
 */
describe('oxlint preset: no-unused-private-class-members', () => {
  test('is off, as oxlint 1.98 reports used TypeScript private members', () => {
    expect(BaseLintConfig.create().rules?.['no-unused-private-class-members']).toBe('off');
  });
});
