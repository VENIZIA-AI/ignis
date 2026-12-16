import type TypeScript from 'typescript';
import { ZodNameLocator } from './locator';
import type { ZodNamesProject } from './project';
import { ZodNameRewrites } from './rewrites';
import { ZodNameRoles, ZodNameSyntax } from './syntax';
import type { IZodNameLocation, IZodPlannedUnit, TTypeScript } from './types';

/** A name a unit cannot take, unless every unit in `unless` is renamed too, or while `while` is renamed. */
export interface IZodNameCollision {
  reason: string;
  /** The name that is held. */
  name: string;
  /** Whether it is held by a type inferred from the same schema, so no other spelling is tried. */
  isSibling: boolean;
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
      units.flatMap((unit) => {
        return [...unit.declarations].map((key): [string, IZodPlannedUnit] => {
          return [key, unit];
        });
      }),
    );

    const found = new Map(
      units.map((unit) => {
        return [
          unit,
          unit.locations
            .filter(({ isScoped }) => {
              return isScoped;
            })
            .flatMap((location) => {
              return project.holding(location.file).flatMap(({ entry, source }) => {
                return ZodNameRefusals.at({
                  ...opts,
                  unit,
                  location,
                  source,
                  checker: entry.service.getProgram()?.getTypeChecker(),
                  owners,
                });
              });
            }),
        ];
      }),
    );
    ZodNameRefusals.giveToLater({ found, shown: opts.shown });

    return found;
  }

  /** Of two types that would take one name, the one declared later is the one that cannot. */
  private static giveToLater(opts: {
    found: Map<IZodPlannedUnit, IZodNameCollision[]>;
    shown: (file: string) => string;
  }): void {
    const { found, shown } = opts;

    for (const [unit, collisions] of found) {
      const kept = collisions.filter((collision) => {
        const rival = collision.while;

        if (!rival || !unit.isTypeOnly || !rival.isTypeOnly) {
          return true;
        }

        if (ZodNameRefusals.isBefore({ unit: rival, other: unit })) {
          return true;
        }

        found.get(rival)?.push({
          ...collision,
          reason: ZodNameRefusals.wantedBy({ name: collision.name, winner: unit, shown }),
          while: unit,
        });

        return false;
      });
      found.set(unit, kept);
    }
  }

  /** Why a name another renamed declaration takes cannot be had. */
  private static wantedBy(opts: {
    name: string;
    winner: IZodPlannedUnit;
    shown: (file: string) => string;
  }): string {
    const { name, winner, shown } = opts;

    return `"${name}" is wanted by ${winner.oldName} (${shown(winner.file)}:${winner.line}) too`;
  }

  /** Whether `unit` is declared before `other`, by file and then line. */
  static isBefore(opts: { unit: IZodPlannedUnit; other: IZodPlannedUnit }): boolean {
    const { unit, other } = opts;

    return unit.file === other.file ? unit.line < other.line : unit.file < other.file;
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
      .map(({ name }) => {
        return name;
      })
      .filter((name) => {
        return name !== unit.oldName;
      });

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

      return ZodNameLocator.keysOf({ typescript: ts, symbol: target }).map((key) => {
        return owners.get(key);
      });
    };

    const isLocalAlias = (symbol: TypeScript.Symbol) => {
      return (symbol.declarations ?? []).some((each) => {
        return ts.isImportSpecifier(each) && each.propertyName !== undefined;
      });
    };

    const place = `${opts.shown(location.file)}:${location.line}`;

    const isInferredAlike = (symbol: TypeScript.Symbol) => {
      const target = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

      return (target.declarations ?? []).some((each) => {
        return (
          ZodNameSyntax.inferenceOf({ typescript: ts, node: each })?.schema === unit.typeSchema
        );
      });
    };

    return names.flatMap((name) => {
      const reason = `"${name}" is already visible at ${place}`;
      const found: IZodNameCollision[] = [];
      const held = visible.find((symbol) => {
        return symbol.name === name;
      });

      if (held) {
        const holders = ownersOf(held);
        const isLeaving =
          !isLocalAlias(held) &&
          holders.length > 0 &&
          holders.every((holder) => {
            return holder !== undefined && holder.valueName !== name && holder.typeName !== name;
          });

        found.push({
          reason,
          name,
          isSibling: unit.typeSchema !== undefined && isInferredAlike(held),
          unless: isLeaving
            ? holders.flatMap((holder) => {
                return holder ?? [];
              })
            : [],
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
          visible.some((symbol) => {
            return symbol.name === other.oldName && ownersOf(symbol).includes(other);
          });

        if (isSeen) {
          found.push({
            reason: ZodNameRefusals.wantedBy({ name, winner: other, shown: opts.shown }),
            name,
            isSibling: unit.typeSchema !== undefined && other.typeSchema === unit.typeSchema,
            unless: [],
            while: other,
          });
        }
      }

      return found;
    });
  }
}
