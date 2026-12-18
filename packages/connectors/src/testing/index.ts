/** Test-only entry (`@venizia/ignis-connectors/testing`): never re-exported from a production barrel. */
export { TransactionStates } from '#src/relational/core/datasources/transaction-lifecycle';
export type { TTransactionState } from '#src/relational/core/datasources/transaction-lifecycle';
export * from './transaction-double.ts';
export * from './repository-double.ts';
