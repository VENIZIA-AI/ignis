import type { IdType } from '#src/models/common/index';
import type { Authentication } from '../authenticate/common/constants/index.ts';
import type { IAuthUser } from '../authenticate/common/types/index.ts';
import type { Authorization } from '../authorize/common/constants/index.ts';

declare module 'hono' {
  interface ContextVariableMap {
    [Authentication.CURRENT_USER]: IAuthUser;
    [Authentication.AUDIT_USER_ID]: IdType;
    [Authentication.SKIP_AUTHENTICATION]: boolean;
    /**
     * Rule sets built for THIS request, keyed by enforcer name. A single slot used to hold one
     * anonymous rule set, so a second `authorize()` naming a different enforcer silently evaluated
     * against the first one's rules - and nothing could detect the mismatch, because the value
     * carried no ownership.
     */
    [Authorization.RULES]: Map<string, unknown>;
    [Authorization.SKIP_AUTHORIZATION]: boolean;
    /** Set by the authorize middleware on entry: the request's route runs authorization, so reads with include are checked. */
    [Authorization.GUARDED]: boolean;
  }
}
