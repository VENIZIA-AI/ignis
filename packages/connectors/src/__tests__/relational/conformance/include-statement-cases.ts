import { defineIncludeJsonOrderCases } from './include-json-order-cases';
import { defineIncludeStatementNewCases } from './include-statement-new-cases';
import { defineIncludeRefusalCases } from './include-statement-refusal-cases';
import { defineIncludeRowCases } from './include-statement-row-cases';
import { defineIncludeValueCases } from './include-statement-value-cases';
import type { IIncludeContext } from './include-statement-harness';

export type { IIncludeContext } from './include-statement-harness';

/** Every case of the include statement, for any database a caller brings. */
export const defineIncludeStatementCases = (context: IIncludeContext) => {
  defineIncludeRowCases(context);
  defineIncludeValueCases(context);
  defineIncludeStatementNewCases(context);
  defineIncludeRefusalCases(context);
  defineIncludeJsonOrderCases(context);
};
