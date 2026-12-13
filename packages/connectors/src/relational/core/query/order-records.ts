import { Sorts } from '@venizia/ignis-kernel';
import type { TSortDirection } from '@venizia/ignis-kernel';
import { Column, is } from 'drizzle-orm';
import type { AnyColumn, SQL, SQLWrapper } from 'drizzle-orm';

/** What an order node IGNIS built sorts by: the value, and the column of the table it is read from. */
export interface IOrderRecord {
  column: AnyColumn;
  /** The SQL that gives the value: the column itself, or an extraction from it. */
  expression: SQLWrapper;
  direction: TSortDirection;
}

/** The order nodes IGNIS builds for a plain column, known by identity: no SQL is read back. */
export class OrderRecords {
  private static readonly records = new WeakMap<object, IOrderRecord>();

  static add(opts: { target: AnyColumn | SQLWrapper; pair: { asc: SQL; desc: SQL } }) {
    const { target, pair } = opts;

    if (!is(target, Column)) {
      return;
    }

    OrderRecords.records.set(pair.asc, {
      column: target,
      expression: target,
      direction: Sorts.ASC,
    });
    OrderRecords.records.set(pair.desc, {
      column: target,
      expression: target,
      direction: Sorts.DESC,
    });
  }

  /** An order node built on a path into a JSON column. */
  static addNode(opts: { node: SQL; record: IOrderRecord }) {
    OrderRecords.records.set(opts.node, opts.record);
  }

  static find(opts: { node: object }): IOrderRecord | undefined {
    return OrderRecords.records.get(opts.node);
  }
}
