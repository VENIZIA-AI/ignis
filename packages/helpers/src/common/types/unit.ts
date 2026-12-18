/** A measured quantity: a `value` counted in a `unit`. `IDuration` and `ISize` extend it, and every option that carries a unit takes one of them. */
export interface IUnit<TUnitLabel, TUnitValue = number> {
  unit: TUnitLabel;
  value: TUnitValue;
}
