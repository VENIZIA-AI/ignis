import { describe, expect, test, setDefaultTimeout } from 'bun:test';
import { BaseLintConfig } from '../linters';
import { SwitchCaseBracesRule } from '../linters/rules';

// The tests of this file run a compiler or a linter: over bun's 5 s default in a parallel run on a small CI runner.
setDefaultTimeout(30_000);

/** The preset keeps the braces rule: `curly` for control-flow bodies and the switch-case check. */
describe('the braces rule stays in the preset', () => {
  test('BaseLintConfig.create() pins curly: all and unicorn/switch-case-braces: always', () => {
    const curly = BaseLintConfig.create()
      .overrides?.map((override) => {
        return override.rules?.curly;
      })
      .find(Boolean);

    expect(curly).toEqual(['error', 'all']);
    expect(BaseLintConfig.create().rules?.[SwitchCaseBracesRule.NAME]).toEqual(
      SwitchCaseBracesRule.build(),
    );
  });
});
