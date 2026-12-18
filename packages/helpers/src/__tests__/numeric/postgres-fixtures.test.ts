import { Numeric, NumericRounding } from '#src/modules/numeric/index';
import { describe, expect, test } from 'bun:test';
import fixture from './fixtures/postgres-numeric.json';

// Expected values come from PostgreSQL's own round() (halves away from zero) and trunc() (toward zero),
// generated once and committed: the suite needs no database.
const Wide = Numeric.define({ digit: 10, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

describe(`Numeric against ${fixture.source}`, () => {
  for (const row of fixture.rows) {
    const { digit } = row;

    test(`digit ${digit}: ${row.a} x ${row.by}, ${row.a} x ${row.num} / ${row.den}, round ${row.value}`, () => {
      const a = Wide.parse({ input: row.a });
      const by = Wide.parse({ input: row.by });
      const num = Wide.parse({ input: row.num });
      const den = Wide.parse({ input: row.den });
      const value = Wide.parse({ input: row.value });

      expect(a.mul({ by, digit, rounding: NumericRounding.HALF_AWAY_FROM_ZERO }).toString()).toBe(
        row.mul.halfAway,
      );
      expect(a.mul({ by, digit, rounding: NumericRounding.DOWN }).toString()).toBe(row.mul.down);
      expect(
        a.ratio({ num, den, digit, rounding: NumericRounding.HALF_AWAY_FROM_ZERO }).toString(),
      ).toBe(row.ratio.halfAway);
      expect(a.ratio({ num, den, digit, rounding: NumericRounding.DOWN }).toString()).toBe(
        row.ratio.down,
      );
      expect(value.round({ digit, rounding: NumericRounding.HALF_AWAY_FROM_ZERO }).toString()).toBe(
        row.round.halfAway,
      );
      expect(value.round({ digit, rounding: NumericRounding.DOWN }).toString()).toBe(
        row.round.down,
      );
    });
  }
});
