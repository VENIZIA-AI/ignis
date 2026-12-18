import { defineIncludeJSONOrderCases } from './include-json-order-cases.ts';
import { defineIncludeStatementNewCases } from './include-statement-new-cases.ts';
import { defineIncludeRefusalCases } from './include-statement-refusal-cases.ts';
import { defineIncludeRowCases } from './include-statement-row-cases.ts';
import { defineIncludeValueCases } from './include-statement-value-cases.ts';
import type { IIncludeContext } from './include-statement-harness.ts';

export type { IIncludeContext } from './include-statement-harness.ts';

/** Every case of the include statement, for any database a caller brings. */
export const defineIncludeStatementCases = (context: IIncludeContext) => {
  defineIncludeRowCases(context);
  defineIncludeValueCases(context);
  defineIncludeStatementNewCases(context);
  defineIncludeRefusalCases(context);
  defineIncludeJSONOrderCases(context);
};
