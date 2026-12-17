import { ZodNameRoles } from './syntax';
import type { IZodNameLocation, IZodPlannedUnit } from './types';

/** What a rename writes at each place. */
export class ZodNameRewrites {
  /**
   * The names written at `location`. A place of a name a const and a type share takes its side's name; an import takes
   * the names its file uses, and a re-export takes both.
   */
  static partsOf(opts: {
    unit: IZodPlannedUnit;
    location: IZodNameLocation;
  }): Array<{ name: string; isType: boolean }> {
    const { unit, location } = opts;
    const value = { name: unit.valueName, isType: false };
    const type = { name: unit.typeName, isType: true };

    if (!unit.isShared) {
      return [value];
    }

    if (location.role === ZodNameRoles.VALUE) {
      return [value];
    }

    if (location.role === ZodNameRoles.TYPE) {
      return [type];
    }

    if (location.role === ZodNameRoles.EXPORT) {
      return [value, type];
    }

    const inFile = unit.locations.filter(({ file }) => {
      return file === location.file;
    });
    const isPassedOn = inFile.some(({ isLocalExport }) => {
      return isLocalExport;
    });
    const used = [value, type].filter((part) => {
      return (
        isPassedOn ||
        inFile.some(({ role }) => {
          return role === (part.isType ? ZodNameRoles.TYPE : ZodNameRoles.VALUE);
        })
      );
    });

    return used.length > 0 ? used : [value, type];
  }

  /** The text that replaces the span at `location`. */
  static textAt(opts: { unit: IZodPlannedUnit; location: IZodNameLocation }): string {
    const { unit, location } = opts;
    const { isTypeOnlyClause, isTypeOnlySpecifier, role, prefix, suffix } = location;
    const isSpecifier = role === ZodNameRoles.IMPORT || role === ZodNameRoles.EXPORT;
    const parts = ZodNameRewrites.partsOf({ unit, location }).map((part, index) => {
      // A `type` written before the specifier stays with the first name only.
      const isMarked =
        unit.isShared &&
        isSpecifier &&
        !isTypeOnlyClause &&
        (index === 0 ? part.isType && !isTypeOnlySpecifier : part.isType || isTypeOnlySpecifier);

      return isMarked ? `type ${part.name}` : part.name;
    });
    // `export { old }` answers the suffix `as old`, which would keep the old name public.
    const keptSuffix = role === ZodNameRoles.EXPORT && suffix.startsWith(' as ') ? '' : suffix;

    return `${prefix}${parts.join(', ')}${keptSuffix}`;
  }

  /** The rewritten text of every file the units touch, and how many places changed in each. */
  static apply(opts: {
    units: ReadonlyArray<IZodPlannedUnit>;
    read: (file: string) => string;
  }): Map<string, { text: string; places: number }> {
    const edits = new Map<string, Array<{ start: number; length: number; text: string }>>();

    for (const unit of opts.units) {
      for (const location of unit.locations) {
        const { file, start, length } = location;
        const text = ZodNameRewrites.textAt({ unit, location });
        const known = edits.get(file) ?? [];
        known.push({ start, length, text });
        edits.set(file, known);
      }
    }

    return new Map(
      [...edits].map(([file, changes]) => {
        const text = changes
          .toSorted((left, right) => {
            return right.start - left.start;
          })
          .reduce((source, change) => {
            return (
              source.slice(0, change.start) +
              change.text +
              source.slice(change.start + change.length)
            );
          }, opts.read(file));

        return [file, { text, places: changes.length }];
      }),
    );
  }
}
