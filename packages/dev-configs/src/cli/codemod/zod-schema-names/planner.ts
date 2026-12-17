import { ZodSchemaConventionRule } from '../../../linters/house';
import { ZodNameDetector } from './detector';
import { ZodNameExports } from './exports';
import { ZodNameLocator } from './locator';
import { ZodNamesProject } from './project';
import { ZodNameRefusals } from './refusals';
import type { IZodNameCollision } from './refusals';
import { ZodNameRewrites } from './rewrites';
import type { IZodListedName, IZodPlannedUnit, TTypeScript } from './types';
import { ZodNameVerifier } from './verifier';

/** Why a unit cannot be written as it is. */
interface IZodNameFailure {
  reason: string;
  /** Whether a type's other spelling could get past it. */
  isRespellable: boolean;
}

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
      read: (file) => {
        return project.read(file);
      },
    });

    const lineOf = (place: { file: string; position: number }) => {
      return (project.read(place.file) ?? '').slice(0, place.position).split('\n').length;
    };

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

      if (reason !== undefined) {
        refuse(unit, reason);

        return [];
      }

      return [found];
    });

    const findCollisions = () => {
      return ZodNameRefusals.collisions({ typescript, project, units: located, shown });
    };

    let collisions = findCollisions();
    const verifier = new ZodNameVerifier({ typescript, project, files });
    let accepted = new Set(located);
    let changes = new Map<string, { text: string; places: number }>();

    if (accepted.size > 0) {
      verifier.record({
        files: located.flatMap(({ locations }) => {
          return locations.map(({ file }) => {
            return file;
          });
        }),
      });
    }

    // Each round refuses names, or gives a type its other spelling, until what is left can all be written. Local
    // changes are looked at last: a name refused for good is not reported as waiting for a commit.
    while (accepted.size > 0) {
      let failed = ZodNamePlanner.collided({ accepted, collisions });
      let next = new Map<string, { text: string; places: number }>();

      if (failed.size === 0) {
        next = ZodNameRewrites.apply({
          units: [...accepted],
          read: (file) => {
            return project.read(file) ?? '';
          },
        });
        failed = ZodNamePlanner.broken({
          project,
          verifier,
          changes: next,
          units: [...accepted],
          shown,
        });
      }

      const respelled = [...failed].filter(([unit, failure]) => {
        return failure.isRespellable && ZodNamePlanner.respell({ unit });
      });

      if (respelled.length > 0) {
        collisions = findCollisions();
        continue;
      }

      if (failed.size === 0) {
        const dirtyUnits = [...accepted].flatMap((unit) => {
          const dirty = unit.locations.find(({ file }) => {
            return blocked.has(file);
          });

          return dirty ? [{ unit, dirty }] : [];
        });

        for (const { unit, dirty } of dirtyUnits) {
          isBlocked = true;
          failed.set(unit, {
            reason: `refused: ${shown(dirty.file)} has local changes (commit, stash or "git add" them, then run again)`,
            isRespellable: false,
          });
        }
      }

      if (failed.size === 0) {
        changes = next;
        break;
      }

      for (const [unit, { reason }] of failed) {
        refuse(unit, reason);
      }

      accepted = new Set(
        [...accepted].filter((unit) => {
          return !failed.has(unit);
        }),
      );
    }

    return { units: [...accepted], changes, listed, isBlocked };
  }

  /** The units whose new name something holds, as long as the units it depends on are the accepted ones. */
  private static collided(opts: {
    accepted: ReadonlySet<IZodPlannedUnit>;
    collisions: ReadonlyMap<IZodPlannedUnit, IZodNameCollision[]>;
  }): Map<IZodPlannedUnit, IZodNameFailure> {
    const { accepted, collisions } = opts;
    const failed = new Map<IZodPlannedUnit, IZodNameFailure>();

    for (const unit of accepted) {
      const held = (collisions.get(unit) ?? []).filter((each) => {
        return each.while
          ? accepted.has(each.while)
          : each.unless.length === 0 ||
              each.unless.some((other) => {
                return !accepted.has(other);
              });
      });
      const [first] = held;

      if (first) {
        failed.set(unit, {
          reason: first.reason,
          isRespellable: held.every((each) => {
            return !each.isSibling && each.name === unit.typeName;
          }),
        });
      }
    }

    return failed;
  }

  /** The units the rewrite would leave with new type errors, tried over the text the services read. */
  private static broken(opts: {
    project: ZodNamesProject;
    verifier: ZodNameVerifier;
    changes: ReadonlyMap<string, { text: string }>;
    units: ReadonlyArray<IZodPlannedUnit>;
    shown: (file: string) => string;
  }): Map<IZodPlannedUnit, IZodNameFailure> {
    const { project, verifier, changes, units, shown } = opts;

    for (const [file, { text }] of changes) {
      project.write({ file, text });
    }

    const errors = verifier.added();

    const changedFiles = changes.keys();

    for (const file of changedFiles) {
      project.write({ file, text: undefined });
    }

    const blamed = ZodNameVerifier.blame({ errors, units });

    // Of the types blamed for one name, the one declared first keeps it.
    const types = [...blamed.keys()].filter(({ isTypeOnly }) => {
      return isTypeOnly;
    });

    for (const unit of types) {
      const rivals = types.filter((other) => {
        return other !== unit && other.typeName === unit.typeName;
      });
      const isFirst = rivals.every((other) => {
        return ZodNameRefusals.isBefore({ unit, other });
      });

      if (rivals.length > 0 && isFirst) {
        blamed.delete(unit);
      }
    }

    return new Map(
      [...blamed].map(([unit, error]) => {
        return [
          unit,
          {
            reason: `does not type-check after the rename: ${shown(error.file)}:${error.line} TS${error.code} ${error.message}`,
            isRespellable: true,
          },
        ];
      }),
    );
  }

  /** Gives a type its other spelling, `XType` for `TX`, once; answers whether there was one. */
  private static respell(opts: { unit: IZodPlannedUnit }): boolean {
    const { unit } = opts;
    const { typeFallback } = unit;

    if (typeFallback === undefined) {
      return false;
    }

    unit.typeName = typeFallback;
    unit.valueName = unit.isShared ? unit.valueName : typeFallback;
    delete unit.typeFallback;

    return true;
  }
}
