/** A measured quantity: a `value` counted in a `unit`. Same shape as `IUnit` of `@venizia/ignis-helpers`, which this package cannot import. */
export interface IUnit<TUnitLabel, TUnitValue = number> {
  unit: TUnitLabel;
  value: TUnitValue;
}

/** The size unit the checks report in. The string is the one of `SizeUnits` in `@venizia/ignis-helpers`. */
export class SizeUnits {
  static readonly BYTE = 'byte';
}

/** One of the `SizeUnits` values. */
export type TSizeUnit = typeof SizeUnits.BYTE;

/** A size: a `value` counted in `unit`. A value is assignable to `ISize` of `@venizia/ignis-helpers`. */
export interface ISize extends IUnit<TSizeUnit> {}

/** Builds the size a check reports. Math stays in bytes until a result is built. */
export class UnitValue {
  static bytes(value: number): ISize {
    return { value, unit: SizeUnits.BYTE };
  }
}
