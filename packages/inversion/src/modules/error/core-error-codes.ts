import type { TConstValue } from '#src/common/types';
import { MessageCode } from './message-code.ts';

/**
 * Framework-level failures that are not specific to one connector or component. Clients branch on the code, so these
 * strings ARE a public contract. Built via {@link MessageCode.build}, which rejects a malformed code at import time;
 * `core.*` and `database.*` belong to IGNIS, applications use their own namespace.
 */
export class CoreErrorCodes {
  static readonly NOT_SUPPORTED = MessageCode.build({ parts: ['core', 'not_supported'] });
  static readonly DATABASE_CONFLICT = MessageCode.build({ parts: ['database', 'conflict'] });
}

/** Valid `CoreErrorCodes` values. */
export type TCoreErrorCode = TConstValue<typeof CoreErrorCodes>;
