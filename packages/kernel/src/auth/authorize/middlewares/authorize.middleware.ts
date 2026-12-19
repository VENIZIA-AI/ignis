import { AuthorizationProvider } from '../providers/index.ts';

/** Builds the authorization middleware for a route from an `IAuthorizationSpec`; `enforcerName` selects a registered enforcer, else the default one is used. */
export const authorize = new AuthorizationProvider().value();
