import { describe, expect, test } from 'bun:test';
import { BaseLintConfig, BrowserLintConfig, ReactLintConfig } from '../linters';
import { PreferNullishCoalescingRule } from '../linters/rules';

const rule = (config: { rules?: Record<string, unknown> }) => {
  return config.rules?.[PreferNullishCoalescingRule.NAME];
};

/**
 * `value?.trim() || fallback` is an intentional empty-string fallback: `??` keeps `''` and changes
 * behaviour. The base preset allows `||` on a string and keeps reporting it on every other type.
 */
describe('prefer-nullish-coalescing in the oxlint presets', () => {
  test('BaseLintConfig.create() allows || on a string and nothing else', () => {
    expect(rule(BaseLintConfig.create())).toEqual([
      'error',
      { ignorePrimitives: { string: true } },
    ]);
  });

  test('the base preset is the same entry as the rule builder with the string option', () => {
    expect(rule(BaseLintConfig.create())).toEqual(
      PreferNullishCoalescingRule.build({ ignorePrimitives: { string: true } }),
    );
  });

  test('the base never ignores number, boolean or bigint', () => {
    const entry = rule(BaseLintConfig.create()) as [
      string,
      { ignorePrimitives: Record<string, boolean> },
    ];

    expect(Object.keys(entry[1].ignorePrimitives)).toEqual(['string']);
  });

  test('the browser and React presets inherit the string option', () => {
    expect(rule(BrowserLintConfig.create())).toEqual(rule(BaseLintConfig.create()));
    expect(rule(ReactLintConfig.create())).toEqual(rule(BaseLintConfig.create()));
  });
});
