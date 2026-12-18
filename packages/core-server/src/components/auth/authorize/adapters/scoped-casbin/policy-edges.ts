import type { IdType } from '@venizia/ignis-kernel';
import type { TConstValue, TNullable } from '@venizia/ignis-helpers/common';
import type { TGrantRow } from './common/index.ts';

/** The `edge` values of a `TPrincipalPolicyRow`: which branch of the principal-policy statement produced the row. */
export class PrincipalPolicyEdges {
  static readonly DIRECT = 'direct';
  static readonly ROLE_EDGE = 'roleEdge';
  static readonly ROLE_GRANT = 'roleGrant';
  static readonly DOMAIN_EDGE = 'domainEdge';
}

/** A row from the single principal-policy statement; `edge` says which branch produced it. */
export type TPrincipalPolicyRow = TGrantRow & {
  edge: TConstValue<typeof PrincipalPolicyEdges>;
  variant: string;
  targetType: TNullable<string>;
  targetId: IdType;
};
