import {
  PostgresTransactionDouble,
  SqliteTransactionDouble,
  TransactionDouble,
} from '#src/testing/index';
import type { ITransactionParityProbe } from './parity-suite.ts';
import { runTransactionParity, TransactionEndStatements } from './parity-suite.ts';

/**
 * The double runs the same parity table as the real handle on PGlite and libsql
 * (`real-handle-parity.test.ts`). `commitCount + rollbackCount` stands where the real handle counts
 * the COMMIT/ROLLBACK statements its connection ran.
 */
const buildDoubleProbe = (opts: {
  create: (doubleOpts: { commitError?: Error; rollbackError?: Error }) => TransactionDouble;
}): ITransactionParityProbe => {
  return {
    begin: async (beginOpts) => {
      const failure = beginOpts?.failure;

      const double = opts.create({
        commitError:
          failure?.statement === TransactionEndStatements.COMMIT ? failure.error : undefined,
        rollbackError:
          failure?.statement === TransactionEndStatements.ROLLBACK ? failure.error : undefined,
      });

      return {
        transaction: double,
        countEndStatements: () => {
          return double.commitCount + double.rollbackCount;
        },
      };
    },
  };
};

runTransactionParity({
  subject: 'TransactionDouble',
  probe: () => {
    return buildDoubleProbe({
      create: (doubleOpts) => {
        return new TransactionDouble(doubleOpts);
      },
    });
  },
});

runTransactionParity({
  subject: 'PostgresTransactionDouble',
  probe: () => {
    return buildDoubleProbe({
      create: (doubleOpts) => {
        return new PostgresTransactionDouble(doubleOpts);
      },
    });
  },
});

runTransactionParity({
  subject: 'SqliteTransactionDouble',
  probe: () => {
    return buildDoubleProbe({
      create: (doubleOpts) => {
        return new SqliteTransactionDouble(doubleOpts);
      },
    });
  },
});
