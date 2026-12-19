import type { Env } from 'hono';
import { AuthenticationProvider } from '../providers/index.ts';

/** Route middleware factory: `authenticate({ strategies, mode })` authenticates a request with the named strategies, `mode` defaulting to `any`. */
export const authenticate = new AuthenticationProvider<Env>().value();
