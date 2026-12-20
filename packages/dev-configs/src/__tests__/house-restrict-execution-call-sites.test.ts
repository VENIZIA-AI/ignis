import { describe, expect, test } from 'bun:test';
import { RestrictExecutionCallSitesRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = RestrictExecutionCallSitesRule.NAME;

const CORE = "import { Execution } from '@venizia/ignis-helpers/core';";

const FRAMES = "import { ExecutionFrames } from '@venizia/ignis-helpers/core';";

const SCOPED = "Execution.run({ mode: 'scoped', task });";

const ROOT = "Execution.run({ mode: 'scoped', isRoot: true, task });";

/** The id of the message a finding carries. */
const idOf = (message: string) => {
  return message.includes('root frame') ? 'root' : 'restricted';
};

/** The ids the rule reports for each snippet, in the order of the snippets, all in files of one folder. */
const idsOf = (opts: {
  codes: string[];
  directory?: string;
  allow?: string[];
  allowRoot?: string[];
}) => {
  const { allow, allowRoot } = opts;
  const results = LintFixture.batch({
    codes: opts.codes,
    directory: opts.directory,
    rules: { [NAME]: RestrictExecutionCallSitesRule.build({ allow, allowRoot }) },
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

const indexed = (cases: [string, string][]) => {
  return cases.map(([name], index) => {
    return [name, index] as const;
  });
};

const codesOf = (cases: [string, string][]) => {
  return cases.map(([, code]) => {
    return code;
  });
};

const REPORTED: [name: string, code: string][] = [
  ['a named import', `${CORE}\n${SCOPED}`],
  ['an alias', "import { Execution as Scope } from '@venizia/ignis';\nScope.run({ task });"],
  ['the ignis root', `import { Execution } from '@venizia/ignis';\n${SCOPED}`],
  ['an ignis sub-path', `import { Execution } from '@venizia/ignis/helpers';\n${SCOPED}`],
  ['the helpers root', `import { Execution } from '@venizia/ignis-helpers';\n${SCOPED}`],
  ['a namespace', "import * as ignis from '@venizia/ignis';\nignis.Execution.run({ task });"],
  ['a value passed on', `${CORE}\nexport const run = Execution.run;`],
  ['an optional call', `${CORE}\nExecution?.run({ task });`],
  ['a computed name', `${CORE}\nExecution['run']({ task });`],
  ['a computed name it cannot read', `${CORE}\nExecution[key]({ task });`],
  ['a template name', `${CORE}\nExecution[\`run\`]({ task });`],
  ['an unreadable frame method', `${FRAMES}\nExecutionFrames[key]({ task });`],
  ['a destructuring by a computed name', `${CORE}\nconst { [key]: run } = Execution;`],
  ['a non-null wrapper', `${CORE}\nExecution!.run({ task });`],
  ['a destructuring', `${CORE}\nconst { run } = Execution;`],
  ['ExecutionFrames.run', `${FRAMES}\nExecutionFrames.run({ frame, task });`],
  ['ExecutionFrames.root', `${FRAMES}\nExecutionFrames.root({ task });`],
];

const LEFT_ALONE: [name: string, code: string][] = [
  [
    'the other methods',
    `${CORE}\nExecution.sleep({ duration });\nExecution.current();\nExecution.fireAndForget({ scope, execution });`,
  ],
  ['the other frame methods', `${FRAMES}\nExecutionFrames.listener({ handler });`],
  ['another method written as a template', `${CORE}\nExecution[\`sleep\`]({ ms: 1 });`],
  ['another library', "import { Execution } from 'some-library';\nExecution.run({ task });"],
  [
    'a sibling package',
    "import { Execution } from '@venizia/ignis-kernel';\nExecution.run({ task });",
  ],
  [
    'a look-alike package',
    "import { Execution } from '@venizia/ignis-helpersx';\nExecution.run({ task });",
  ],
  ['a local import', "import { Execution } from './jobs';\nExecution.run({ task });"],
  ['a class of the file', 'class Execution { static run() {} }\nExecution.run();'],
  ['a shadowing parameter', `${CORE}\nexport const f = (Execution: IRunner) => Execution.run();`],
  [
    'another export under the name',
    "import { Job as Execution } from '@venizia/ignis';\nExecution.run();",
  ],
  ['an unrelated run', `${CORE}\njob.run(); task.run({ isRoot: true });`],
  ['a type', `${CORE}\nexport type TRun = typeof Execution.run;`],
  [
    'a type-only import',
    "import type { Execution } from '@venizia/ignis';\nexport type TRun = typeof Execution.run;",
  ],
];

const NOT_ROOT: [name: string, options: string][] = [
  ['isRoot: false', "{ mode: 'scoped', isRoot: false, task }"],
  ['isRoot: undefined', "{ mode: 'scoped', isRoot: undefined, task }"],
  ['no isRoot', "{ mode: 'scoped', task }"],
  ['an isRoot written after a spread', '{ ...base, isRoot: false }'],
  ['a system run with a spread', "{ ...base, mode: 'system', reason: 'r', task }"],
];

const MAY_BE_ROOT: [name: string, line: string][] = [
  ['an expression', "Execution.run({ mode: 'scoped', isRoot: flag, task });"],
  ['a shorthand', "Execution.run({ mode: 'scoped', isRoot, task });"],
  ['a quoted key', "Execution.run({ mode: 'scoped', 'isRoot': true, task });"],
  ['a spread', "Execution.run({ mode: 'scoped', ...extra });"],
  ['a spread after isRoot: false', 'Execution.run({ isRoot: false, ...extra });'],
  ['a computed key', 'Execution.run({ [key]: true, task });'],
  ['a spread after a system mode', "Execution.run({ mode: 'system', ...extra });"],
  ['options held elsewhere', 'Execution.run(options);'],
  ['the method passed on', 'export const run = Execution.run;'],
  ['the method destructured', 'const { run } = Execution;'],
];

const reported = idsOf({ codes: codesOf(REPORTED) });

const leftAlone = idsOf({ codes: codesOf(LEFT_ALONE) });

const notRoot = idsOf({
  codes: NOT_ROOT.map(([, options]) => {
    return `${CORE}\nExecution.run(${options});`;
  }),
  directory: 'src/jobs',
  allow: ['src/jobs/**'],
});

const mayBeRoot = idsOf({
  codes: MAY_BE_ROOT.map(([, line]) => {
    return `${CORE}\n${line}`;
  }),
  directory: 'src/jobs',
  allow: ['src/jobs/**'],
});

describe('restrict-execution-call-sites: calls of the framework', () => {
  test.each(indexed(REPORTED))('with no allow-list, reports %s', (_name, index) => {
    expect(reported[index]).toHaveLength(1);
  });

  test.each(indexed(LEFT_ALONE))('leaves %s alone', (_name, index) => {
    expect(leftAlone[index]).toEqual([]);
  });
});

describe('restrict-execution-call-sites: the allow-lists', () => {
  const allow = ['src/jobs/**'];
  const allowRoot = ['src/listeners/*.ts'];

  test('a file in allow may call, not open a root', () => {
    const [scoped, root, framesRoot, framesRun] = idsOf({
      codes: [
        `${CORE}\n${SCOPED}`,
        `${CORE}\n${ROOT}`,
        `${FRAMES}\nExecutionFrames.root({ task });`,
        `${FRAMES}\nExecutionFrames.run({ frame, task });`,
      ],
      directory: 'src/jobs',
      allow,
      allowRoot,
    });

    expect(scoped).toEqual([]);
    expect(root).toEqual(['root']);
    expect(framesRoot).toEqual(['root']);
    expect(framesRun).toEqual(['root']);
  });

  test('a file in allowRoot may do both', () => {
    const code = [
      "import { Execution, ExecutionFrames } from '@venizia/ignis-helpers/core';",
      SCOPED,
      ROOT,
      'ExecutionFrames.root({ task });',
      'ExecutionFrames.run({ frame, task });',
    ].join('\n');
    const [ids] = idsOf({ codes: [code], directory: 'src/listeners', allow, allowRoot });

    expect(ids).toEqual([]);
  });

  test('another file may do neither', () => {
    const [ids] = idsOf({ codes: [`${CORE}\n${SCOPED}\n${ROOT}`], allow, allowRoot });

    expect(ids).toEqual(['restricted', 'restricted']);
  });

  test.each(indexed(NOT_ROOT))('is not a root: %s', (_name, index) => {
    expect(notRoot[index]).toEqual([]);
  });

  test.each(indexed(MAY_BE_ROOT))('may be a root: %s', (_name, index) => {
    expect(mayBeRoot[index]).toEqual(['root']);
  });
});

describe('restrict-execution-call-sites: presets', () => {
  const findings = (preset: 'base' | 'react', rules?: Record<string, unknown>) => {
    const result = LintFixture.run({
      files: { 'src/a.ts': `${CORE}\n${SCOPED}` },
      rules,
      preset,
    });

    return (result.findings['src/a.ts'] ?? []).filter((finding) => {
      return finding.rule === NAME;
    });
  };

  test('is off in the presets, and an app turns it on', () => {
    expect(findings('base')).toHaveLength(0);
    expect(findings('react')).toHaveLength(0);
    expect(
      findings('base', { [NAME]: RestrictExecutionCallSitesRule.build() }).map((finding) => {
        return finding.severity;
      }),
    ).toEqual(['error']);
  });
});

describe('restrict-execution-call-sites: a name it cannot read', () => {
  test('may open a root, so a file in allow may not use it', () => {
    const codes = [`${CORE}\nExecution[key]({ mode: 'scoped', task });`];
    const [inAllow] = idsOf({ codes, directory: 'src/jobs', allow: ['src/jobs/**'] });
    const [inAllowRoot] = idsOf({ codes, directory: 'src/jobs', allowRoot: ['src/jobs/**'] });

    expect(inAllow).toEqual(['root']);
    expect(inAllowRoot).toEqual([]);
  });
});
