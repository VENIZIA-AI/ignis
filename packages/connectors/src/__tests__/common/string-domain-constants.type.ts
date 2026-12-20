import type { TBigIntMode } from '#src/relational/postgres/models/common/constants';
import type {
  TPrincipalEnricherOptions,
  TUserAuditColumnOpts,
} from '#src/relational/postgres/models/common/types/index';
import type { TIdSchemaType } from '@venizia/ignis-kernel';

/** Compiles only while the option types keep accepting the plain literals they used to be. */
export type TEnricherIdSample = {
  polymorphicIdType: NonNullable<TPrincipalEnricherOptions['polymorphicIdType']> & TIdSchemaType;
  dataType: TUserAuditColumnOpts['dataType'];
  mode: TBigIntMode;
};
