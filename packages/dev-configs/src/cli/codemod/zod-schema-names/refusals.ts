import type TypeScript from 'typescript';
import { ZodNameLocator } from './locator';
import type { ZodNamesProject } from './project';
import { ZodNameRewrites } from './rewrites';
import { ZodNameRoles, ZodNameSyntax } from './syntax';
import type { IZodNameLocation, IZodPlannedUnit, TTypeScript } from './types';

/** A name a unit cannot take, unless every unit in `unless` is renamed too, or while `while` is renamed. */
export interface IZodNameCollision {
  reason: string;
  unless: IZodPlannedUnit[];
  while?: IZodPlannedUnit;
}

/** Why a unit may not be renamed. */
export class ZodNameRefusals {
  /** What the unit's own places say, whatever the other units do. */
  static ofPlaces(opts: {
    unit: IZodPlannedUnit;
    files: ReadonlySet<string>;
    shown: (file: string) => string;
  }): string | undefined {
    const { unit, files, shown } = opts;

    for (const location of unit.locations) {
      const place = `${shown(location.file)}:${location.line}`;

      if (!files.has(location.file)) {
        return `used in ${shown(location.file)}, which the codemod does not write`;
      }

      if (location.isString) {
        return `read by a string at ${place}, which a rename would change`;
      }

      const isSpecifier =
        location.role === ZodNameRoles.IMPORT || location.role === ZodNameRoles.EXPORT;

      if (unit.isShared && isSpecifier && location.isAliased) {
        return `${place} imports or exports it under another name, and one name holds a const and a type`;
      }
    }

    return undefined;
  }

  /** For each unit, the names it would take that something else already holds where the unit is used. */
  static collisions(opts: {
    typescript: TTypeScript;
    project: ZodNamesProject;
    units: ReadonlyArray<IZodPlannedUnit>;
    shown: (file: string) => string;
  }): Map<IZodPlannedUnit, IZodNameCollision[]> {
    const { units, project } = opts;
    const owners = new Map<string, IZodPlannedUnit>(
      units.flatMap((unit) =>
        [...unit.declarations].map((key): [string, IZodPlannedUnit] => [key, unit]),
      ),
    );

    return new Map(
      units.map((unit) => [
        unit,
        unit.locations
          .filter(({ isScoped }) => isScoped)
          .flatMap((location) =>
            project.holding(location.file).flatMap(({ entry, source }) =>
              ZodNameRefusals.at({
                ...opts,
                unit,
                location,
                source,
                checker: entry.service.getProgram()?.getTypeChecker(),
                owners,
              }),
            ),
          ),
      ]),
    );
  }

  private static at(opts: {
    typescript: TTypeScript;
    units: ReadonlyArray<IZodPlannedUnit>;
    shown: (file: string) => string;
    unit: IZodPlannedUnit;
    location: IZodNameLocation;
    source: TypeScript.SourceFile;
    checker: TypeScript.TypeChecker | undefined;
    owners: ReadonlyMap<string, IZodPlannedUnit>;
  }): IZodNameCollision[] {
    const { typescript: ts, units, unit, location, source, checker, owners } = opts;
    const names = ZodNameRewrites.partsOf({ unit, location })
      .map(({ name }) => name)
      .filter((name) => name !== unit.oldName);

    if (!checker || names.length === 0) {
      return [];
    }

    const node = ZodNameSyntax.nodeAt({ typescript: ts, source, position: location.start });
    const { SymbolFlags } = ts;
    const visible = checker.getSymbolsInScope(
      node,
      SymbolFlags.Value | SymbolFlags.Type | SymbolFlags.Namespace | SymbolFlags.Alias,
    );

    const ownersOf = (symbol: TypeScript.Symbol) => {
      const target = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

      return ZodNameLocator.keysOf({ typescript: ts, symbol: target }).map((key) =>
        owners.get(key),
      );
    };

    const isLocalAlias = (symbol: TypeScript.Symbol) =>
      (symbol.declarations ?? []).some(
        (each) => ts.isImportSpecifier(each) && each.propertyName !== undefined,
      );
    const place = `${opts.shown(location.file)}:${location.line}`;

    return names.flatMap((name) => {
      const reason = `"${name}" is already visible at ${place}`;
      const found: IZodNameCollision[] = [];
      const held = visible.find((symbol) => symbol.name === name);

      if (held) {
        const holders = ownersOf(held);
        const isLeaving =
          !isLocalAlias(held) &&
          holders.length > 0 &&
          holders.every(
            (holder) =>
              holder !== undefined && holder.valueName !== name && holder.typeName !== name,
          );

        found.push({
          reason,
          unless: isLeaving ? holders.flatMap((holder) => holder ?? []) : [],
        });
      }

      // Another unit that takes the same name, and is visible here under its present one.
      for (const other of units) {
        const isRival =
          other !== unit &&
          other.oldName !== name &&
          (other.valueName === name || other.typeName === name);
        const isSeen =
          isRival &&
          visible.some(
            (symbol) => symbol.name === other.oldName && ownersOf(symbol).includes(other),
          );

        if (isSeen) {
          found.push({
            reason: `${reason} (${other.oldName} takes it too)`,
            unless: [],
            while: other,
          });
        }
      }

      return found;
    });
  }
}
