import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type ts from 'typescript';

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
 * subject the check must catch. Deleting one makes the gate pass for the wrong reason, so the trim-tests
 * method keeps a committed registry of them and fails when one disappears.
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
  /**
   * The titles in a test file: the first string argument of `test`, `it`, `describe` and of the
   * second call of `test.each(rows)('title', ...)`, with their `.only`/`.skip`/`.if(...)` forms.
   * A `test.each` title is returned as written (`%s` and all): the registry patterns are regular
   * expressions, so the expansion does not matter.
   */
  static async listTitles(opts: { source: string; fileName?: string }): Promise<string[]> {
    const result = await import('typescript');
    const typescript: typeof ts = result.default;
    const file = typescript.createSourceFile(
      opts.fileName ?? 'file.test.ts',
      opts.source,
      typescript.ScriptTarget.Latest,
      true,
    );
    const titles: string[] = [];
    const RUNNERS = new Set(['test', 'it', 'describe']);

    const rootName = (expression: ts.Expression): string | undefined => {
      if (typescript.isIdentifier(expression)) {
        return expression.text;
      }

      if (typescript.isPropertyAccessExpression(expression)) {
        return rootName(expression.expression);
      }

      if (typescript.isCallExpression(expression)) {
        return rootName(expression.expression);
      }

      return undefined;
    };

    const visit = (node: ts.Node): void => {
      if (typescript.isCallExpression(node)) {
        const first = node.arguments[0];
        const root = rootName(node.expression);

        if (
          root !== undefined &&
          RUNNERS.has(root) &&
          first &&
          (typescript.isStringLiteral(first) || typescript.isNoSubstitutionTemplateLiteral(first))
        ) {
          titles.push(first.text);
        }
      }

      typescript.forEachChild(node, visit);
    };

    visit(file);

    return titles;
  }

  /** Checks every entry of the registry against the test files it names. */
  static async run(opts: { root: string; controls: IControlEntry[] }): Promise<IControlsReport> {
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

      const titles = await TestControlsCheck.listTitles({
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
