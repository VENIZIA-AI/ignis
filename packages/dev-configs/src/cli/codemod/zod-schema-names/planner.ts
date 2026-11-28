import { ZodSchemaConventionRule } from '../../../linters/house';
import { ZodNameDetector } from './detector';
import { ZodNameExports } from './exports';
import { ZodNameLocator } from './locator';
import { ZodNamesProject } from './project';
import { ZodNameRefusals } from './refusals';
import { ZodNameRewrites } from './rewrites';
import type { IZodListedName, IZodPlannedUnit, TTypeScript } from './types';
import { ZodNameVerifier } from './verifier';

export interface IZodNamesPlan {
  /** The renames that go ahead. */
  units: IZodPlannedUnit[];
  /** The new text of each file they touch. */
  changes: Map<string, { text: string; places: number }>;
  /** What the codemod leaves to a person, and why. */
  listed: IZodListedName[];
  /** Whether a rename was refused because one of its files has local changes. */
  isBlocked: boolean;
}

/** Which of the names the lint rule reports can be renamed, and what each file reads like after. */
export class ZodNamePlanner {
  static async plan(opts: {
    typescript: TTypeScript;
    root: string;
    /** Every TypeScript file of the project: where references are looked for. */
    files: ReadonlyArray<string>;
    /** The files whose declarations are renamed. */
    targets: ReadonlyArray<string>;
    ignore: ReadonlyArray<string>;
    /** Files that may not be written: a rename that reaches one is refused whole. */
    blocked: ReadonlySet<string>;
    shown: (file: string) => string;
  }): Promise<IZodNamesPlan> {
    const { typescript, root, targets, ignore, blocked, shown } = opts;
    const files = new Set(opts.files);
    const project = new ZodNamesProject(typescript, opts.files);
    const { findings, listed } = await ZodNameDetector.detect({
      typescript,
      root,
      files: targets,
      ignore,
      read: (file) => project.read(file),
    });

    const lineOf = (place: { file: string; position: number }) =>
      (project.read(place.file) ?? '').slice(0, place.position).split('\n').length;

    const { units: declared, unresolved } = ZodNameLocator.units({
      typescript,
      project,
      findings: findings.filter((finding) => {
        const isNameable =
          finding.isType || ZodSchemaConventionRule.isSchemaName({ name: finding.newName });

        if (!isNameable) {
          listed.push({
            file: finding.file,
            line: lineOf(finding),
            name: finding.oldName,
            reason: 'no name to derive from it: name it <What>Schema',
          });
        }

        return isNameable;
      }),
    });

    for (const { file, position, oldName } of unresolved) {
      listed.push({
        file,
        line: lineOf({ file, position }),
        name: oldName,
        reason: 'TypeScript answers no symbol for it',
      });
    }

    let isBlocked = false;

    const refuse = (unit: { file: string; line: number; oldName: string }, reason: string) => {
      listed.push({ file: unit.file, line: unit.line, name: unit.oldName, reason });
    };

    const exports = new ZodNameExports({ typescript, project, root, files, shown });
    const located = declared.flatMap((unit) => {
      const found = ZodNameLocator.locate({ typescript, project, unit });

      if (!found) {
        refuse(unit, 'TypeScript cannot rename it');

        return [];
      }

      const reason =
        ZodNameRefusals.ofPlaces({ unit: found, files, shown }) ??
        exports.refusalOf({ unit: found });
      const dirty = found.locations.find(({ file }) => blocked.has(file));

      if (reason !== undefined) {
        refuse(unit, reason);

        return [];
      }

      if (dirty) {
        isBlocked = true;
        refuse(
          unit,
          `refused: ${shown(dirty.file)} has local changes (commit, stash or "git add" them, then run again)`,
        );

        return [];
      }

      return [found];
    });

    const collisions = ZodNameRefusals.collisions({
      typescript,
      project,
      units: located,
      shown,
    });
    const verifier = new ZodNameVerifier({ typescript, project, files });
    let accepted = new Set(located);
    let changes = new Map<string, { text: string; places: number }>();

    if (accepted.size > 0) {
      verifier.record({
        files: located.flatMap(({ locations }) => locations.map(({ file }) => file)),
      });
    }

    while (accepted.size > 0) {
      const refused = new Map<IZodPlannedUnit, string>();

      for (const unit of accepted) {
        const collision = collisions
          .get(unit)
          ?.find(
            (each) =>
              (each.while ? accepted.has(each.while) : false) ||
              (!each.while &&
                (each.unless.length === 0 || each.unless.some((other) => !accepted.has(other)))),
          );

        if (collision) {
          refused.set(unit, collision.reason);
        }
      }

      if (refused.size === 0) {
        const next = ZodNameRewrites.apply({
          units: [...accepted],
          read: (file) => project.read(file) ?? '',
        });

        for (const [file, { text }] of next) {
          project.write({ file, text });
        }

        const errors = verifier.added();

        for (const file of next.keys()) {
          project.write({ file, text: undefined });
        }

        for (const [unit, error] of ZodNameVerifier.blame({ errors, units: [...accepted] })) {
          refused.set(
            unit,
            `does not type-check after the rename: ${shown(error.file)}:${error.line} TS${error.code} ${error.message}`,
          );
        }

        if (refused.size === 0) {
          changes = next;
          break;
        }
      }

      for (const [unit, reason] of refused) {
        refuse(unit, reason);
      }

      accepted = new Set([...accepted].filter((unit) => !refused.has(unit)));
    }

    return { units: [...accepted], changes, listed, isBlocked };
  }
}
