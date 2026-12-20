import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync } from 'oxc-parser';
import { AstNode } from '../linters/house/common';
import type { TConstValue } from '../linters/rules/common';

/** What a registry entry's `file` is: a test file, or a negative fixture a test needs absent from the result. */
export class ControlEntryTypes {
  static readonly TEST = 'test';
  static readonly FILE = 'file';
}

/** One of `ControlEntryTypes`. */
export type TControlEntryType = TConstValue<typeof ControlEntryTypes>;

const ENTRY_TYPES: ReadonlySet<string> = new Set([ControlEntryTypes.TEST, ControlEntryTypes.FILE]);

/**
 * A positive control is a test that proves a gate can fail: a fixture that must be refused, a broken
 * subject the check must catch. Deleting one makes the gate pass for the wrong reason, so a committed
 * registry lists them and this check fails when one disappears.
 */
export interface IControlEntry {
  /** The gate the control belongs to; reported with a failure. */
  gate: string;
  /** Repository-relative path of the test file. */
  file: string;
  /**
   * `test`: `file` is a test file and `titlePattern` is matched against its titles.
   * `file`: `file` is a NEGATIVE FIXTURE, a file a test needs to be absent from the result (a class the
   * scanner must ignore). It only has to exist: without it the test's "not found" assertion passes for the
   * wrong reason.
   *
   * @default 'test'
   */
  type?: TControlEntryType;
  /** A regular expression matched against the TITLES (suite and case) in that file. Not used by `file` entries. */
  titlePattern?: string;
  /**
   * At least this many titles must match.
   *
   * @default 1
   */
  min?: number;
}

/** One registry entry that failed its check, with the reason. */
export interface IControlProblem {
  entry: IControlEntry;
  message: string;
}

/** Result of `TestControlsCheck.run`: how many registry entries were checked and which failed. */
export interface IControlsReport {
  checked: number;
  problems: IControlProblem[];
}

/** Verifies that every positive control in the registry still exists: its file is present and, for a test entry, enough test titles match its pattern. */
export class TestControlsCheck {
  private static readonly RUNNERS: ReadonlySet<string> = new Set(['test', 'it', 'describe']);

  /**
   * The titles in a test file: the first string argument of `test`, `it`, `describe` and of the
   * second call of `test.each(rows)('title', ...)`, with their `.only`/`.skip`/`.if(...)` forms.
   * A `test.each` title is returned as written (`%s` and all): the registry patterns are regular
   * expressions, so the expansion does not matter. A file that does not parse gives no titles.
   */
  static listTitles(opts: { source: string; fileName?: string }): Promise<string[]> {
    return Promise.resolve(TestControlsCheck.readTitles(opts));
  }

  private static readTitles(opts: { source: string; fileName?: string }): string[] {
    const { program } = parseSync(opts.fileName ?? 'file.test.ts', opts.source);
    const titles: string[] = [];

    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(visit);

        return;
      }

      if (typeof node !== 'object' || node === null) {
        return;
      }

      const title = TestControlsCheck.titleOf({ node });

      if (title !== undefined) {
        titles.push(title);
      }

      const children = Object.values(node);

      for (const child of children) {
        visit(child);
      }
    };

    visit(program);

    return titles;
  }

  /** The text of a string argument: a string literal or a template with no substitution. */
  private static textOf(opts: { node: unknown }): string | undefined {
    const type = AstNode.getType({ node: opts.node });

    if (type === 'Literal') {
      const value = AstNode.readField({ node: opts.node, key: 'value' });

      return typeof value === 'string' ? value : undefined;
    }

    if (type !== 'TemplateLiteral') {
      return undefined;
    }

    const quasis = AstNode.readField({ node: opts.node, key: 'quasis' });
    const [quasi] = Array.isArray(quasis) ? quasis : [];
    const expressions = AstNode.readField({ node: opts.node, key: 'expressions' });
    const cooked = AstNode.readField({
      node: AstNode.readField({ node: quasi, key: 'value' }),
      key: 'cooked',
    });

    return Array.isArray(expressions) && expressions.length === 0 && typeof cooked === 'string'
      ? cooked
      : undefined;
  }

  /** `test`, `it` or `describe` at the root of a callee: `test.only`, `test.each(rows)`, `describe.if(x)`. */
  private static rootName(opts: { node: unknown }): string | undefined {
    const { node } = opts;
    const type = AstNode.getType({ node });

    if (type === 'Identifier') {
      const name = AstNode.readField({ node, key: 'name' });

      return typeof name === 'string' ? name : undefined;
    }

    if (type === 'MemberExpression') {
      return TestControlsCheck.rootName({ node: AstNode.readField({ node, key: 'object' }) });
    }

    if (type === 'CallExpression') {
      return TestControlsCheck.rootName({ node: AstNode.readField({ node, key: 'callee' }) });
    }

    return undefined;
  }

  /** The title a call carries, when the call is a test runner with a string first argument. */
  private static titleOf(opts: { node: object }): string | undefined {
    if (AstNode.getType({ node: opts.node }) !== 'CallExpression') {
      return undefined;
    }

    const args = AstNode.readField({ node: opts.node, key: 'arguments' });
    const [first] = Array.isArray(args) ? args : [];
    const root = TestControlsCheck.rootName({
      node: AstNode.readField({ node: opts.node, key: 'callee' }),
    });

    return root !== undefined && TestControlsCheck.RUNNERS.has(root)
      ? TestControlsCheck.textOf({ node: first })
      : undefined;
  }

  /** Checks every entry of the registry against the test files it names. */
  static run(opts: { root: string; controls: IControlEntry[] }): Promise<IControlsReport> {
    return Promise.resolve(TestControlsCheck.check(opts));
  }

  private static check(opts: { root: string; controls: IControlEntry[] }): IControlsReport {
    const problems: IControlProblem[] = [];

    for (const entry of opts.controls) {
      // The registry is JSON a person writes: its `type` is not what the type says until it is checked.
      if (entry.type !== undefined && !ENTRY_TYPES.has(entry.type)) {
        problems.push({
          entry,
          message: `unknown type '${entry.type}' of the entry for ${entry.file} | expected: ${[...ENTRY_TYPES].join(', ')}`,
        });
        continue;
      }

      const path = join(opts.root, entry.file);

      if (!existsSync(path)) {
        problems.push({
          entry,
          message: `the ${entry.type === ControlEntryTypes.FILE ? 'negative fixture' : 'test file'} ${entry.file} does not exist`,
        });
        continue;
      }

      if (entry.type === ControlEntryTypes.FILE) {
        continue;
      }

      const titles = TestControlsCheck.readTitles({
        source: readFileSync(path, 'utf8'),
        fileName: entry.file,
      });
      const pattern = new RegExp(entry.titlePattern ?? '');
      const matched = titles.filter((title) => {
        return pattern.test(title);
      }).length;
      const min = entry.min ?? 1;

      if (matched < min) {
        problems.push({
          entry,
          message: `${matched} title(s) match /${entry.titlePattern ?? ''}/ in ${entry.file}, ${min} required | the control of gate '${entry.gate}' is gone or renamed`,
        });
      }
    }

    return { checked: opts.controls.length, problems };
  }
}
