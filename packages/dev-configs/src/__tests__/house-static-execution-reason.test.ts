import { describe, expect, test } from 'bun:test';
import { StaticExecutionReasonRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = StaticExecutionReasonRule.NAME;

const IMPORT = "import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';";

const system = (reason: string) => {
  return `Execution.run({ mode: ExecutionModes.SYSTEM, reason: ${reason}, task });`;
};

/** The id of the message a finding carries: the rule words the two of them differently. */
const idOf = (message: string) => {
  return message.includes('is blank') ? 'blank' : 'notStatic';
};

/** The ids the rule reports for each snippet, in the order of the snippets. */
const idsOf = (opts: { codes: string[]; file?: string }) => {
  const results = LintFixture.batch({
    codes: opts.codes,
    rules: { [NAME]: StaticExecutionReasonRule.build() },
    isolated: true,
  });

  return results.map((result) => {
    return result.findings
      .filter((finding) => {
        return finding.rule === NAME;
      })
      .map((finding) => {
        return idOf(finding.message);
      });
  });
};

const ACCEPTED: [name: string, code: string][] = [
  ['a literal', system("'draft order reaper'")],
  ['a template without expressions', system('`draft order reaper`')],
  ['an as const literal', system("'reaper' as const")],
  ['a satisfies literal', system("'reaper' satisfies string")],
  ['a const of the file', `const REASON = 'reaper';\n${system('REASON')}`],
  [
    'a static readonly of a class of the file',
    `class Reasons { static readonly REAPER = 'reaper'; }\n${system('Reasons.REAPER')}`,
  ],
  [
    'a static readonly read through this in a static method',
    `class Job { static readonly REASON = 'reaper'; static go() { return ${system('this.REASON').slice(0, -1)}; } }`,
  ],
  [
    'a static readonly read through this in a static arrow field',
    `class Job { static readonly REASON = 'reaper'; static go = () => ${system('this.REASON').slice(0, -1)}; }`,
  ],
  [
    'an exported class declared later',
    `export const go = () => ${system('Reasons.REAPER')}\nexport class Reasons { static readonly REAPER = \`reaper\`; }`,
  ],
];

const NOT_STATIC: [name: string, code: string][] = [
  ['a template with an expression', system('`reap ${id}`')],
  ['a concatenation', system("'reap ' + id")],
  ['a call', system('buildReason()')],
  ['a parameter', `export const go = (reason: string) => ${system('reason')}`],
  [
    'a shorthand parameter',
    'export const go = (reason: string) => Execution.run({ mode: ExecutionModes.SYSTEM, reason, task });',
  ],
  ['a let', `let REASON = 'reaper';\n${system('REASON')}`],
  ['a const built at run time', `const REASON = build();\n${system('REASON')}`],
  ['an imported constant', `import { Reasons } from './reasons';\n${system('Reasons.REAPER')}`],
  [
    'a static that is not readonly',
    `class Reasons { static REAPER = 'reaper'; }\n${system('Reasons.REAPER')}`,
  ],
  [
    'an instance field',
    `class Reasons { readonly REAPER = 'reaper'; }\n${system('Reasons.REAPER')}`,
  ],
  [
    'this in an instance method',
    `class Job { static readonly REASON = 'reaper'; go() { return ${system('this.REASON').slice(0, -1)}; } }`,
  ],
  ['a computed member', system('Reasons[name]')],
  ['a number', system('1')],
  ['a spread that may supply it', 'Execution.run({ mode: ExecutionModes.SYSTEM, ...options });'],
  [
    'a spread that may replace it',
    "Execution.run({ mode: ExecutionModes.SYSTEM, reason: 'r', ...options });",
  ],
];

const BLANK: [name: string, code: string][] = [
  ['an empty literal', system("''")],
  ['spaces', system("'   '")],
  ['an empty template', system('`  `')],
  ['an empty constant', `const REASON = ' ';\n${system('REASON')}`],
];

const READ: [name: string, code: string][] = [
  ['the literal mode', `${IMPORT}\nExecution.run({ mode: 'system', reason: id, task });`],
  ['an as const mode', `${IMPORT}\nExecution.run({ mode: 'system' as const, reason: id, task });`],
  [
    'aliases',
    "import { Execution as E, ExecutionModes as M } from '@venizia/ignis';\nE.run({ mode: M.SYSTEM, reason: id, task });",
  ],
  [
    'a namespace',
    "import * as ignis from '@venizia/ignis-helpers';\nignis.Execution.run({ mode: ignis.ExecutionModes.SYSTEM, reason: id, task });",
  ],
  [
    'a sub-path',
    "import { Execution, ExecutionModes } from '@venizia/ignis/helpers';\nExecution?.run({ mode: ExecutionModes.SYSTEM, reason: id, task });",
  ],
];

const LEFT_ALONE: [name: string, code: string][] = [
  ['a scoped run', `${IMPORT}\nExecution.run({ mode: ExecutionModes.SCOPED, task });`],
  [
    'a mode of another origin',
    `${IMPORT}\nimport { Modes } from 'x';\nExecution.run({ mode: Modes.SYSTEM, reason: id, task });`,
  ],
  [
    'another library',
    "import { Execution } from 'some-library';\nExecution.run({ mode: 'system', reason: id });",
  ],
  [
    'a sibling package',
    "import { Execution } from '@venizia/ignis-kernel';\nExecution.run({ mode: 'system', reason: id });",
  ],
  ['an unrelated run', `${IMPORT}\njob.run({ mode: 'system', reason: id });`],
  [
    'a class of the file',
    "class Execution { static run(_o: object) {} }\nExecution.run({ mode: 'system', reason: id });",
  ],
  [
    'a shadowing parameter',
    `${IMPORT}\nexport const f = (Execution: IRunner) => Execution.run({ mode: 'system', reason: id });`,
  ],
  ['options held elsewhere', `${IMPORT}\nExecution.run(options);`],
  [
    'a missing reason, which does not compile',
    `${IMPORT}\nExecution.run({ mode: 'system', task });`,
  ],
];

const withImport = (cases: [string, string][]) => {
  return cases.map(([, code]) => {
    return `${IMPORT}\n${code}`;
  });
};

const accepted = idsOf({ codes: withImport(ACCEPTED) });

const notStatic = idsOf({ codes: withImport(NOT_STATIC) });

const blank = idsOf({ codes: withImport(BLANK) });

const read = idsOf({
  codes: READ.map(([, code]) => {
    return code;
  }),
});

const leftAlone = idsOf({
  codes: LEFT_ALONE.map(([, code]) => {
    return code;
  }),
});

const indexed = (cases: [string, string][]) => {
  return cases.map(([name], index) => {
    return [name, index] as const;
  });
};

describe('static-execution-reason: static reasons', () => {
  test.each(indexed(ACCEPTED))('accepts %s', (_name, index) => {
    expect(accepted[index]).toEqual([]);
  });

  test.each(indexed(NOT_STATIC))('reports %s', (_name, index) => {
    expect(notStatic[index]).toEqual(['notStatic']);
  });

  test.each(indexed(BLANK))('reports %s as blank', (_name, index) => {
    expect(blank[index]).toEqual(['blank']);
  });
});

describe('static-execution-reason: which calls', () => {
  test.each(indexed(READ))('reads %s', (_name, index) => {
    expect(read[index]).toEqual(['notStatic']);
  });

  test.each(indexed(LEFT_ALONE))('leaves %s alone', (_name, index) => {
    expect(leftAlone[index]).toEqual([]);
  });
});

describe('static-execution-reason: presets', () => {
  const code = `${IMPORT}\n${system('id')}`;

  const severities = (opts: { file: string; preset: 'base' | 'react' }) => {
    const { file, preset } = opts;
    const result = LintFixture.run({ files: { [file]: code }, preset });

    return (result.findings[file] ?? [])
      .filter((finding) => {
        return finding.rule === NAME;
      })
      .map((finding) => {
        return finding.severity;
      });
  };

  test('is an error in source and off in tests', () => {
    for (const preset of ['base', 'react'] as const) {
      expect(severities({ file: 'src/a.ts', preset })).toEqual(['error']);
      expect(severities({ file: 'src/__tests__/a.test.ts', preset })).toEqual([]);
    }
  });
});
