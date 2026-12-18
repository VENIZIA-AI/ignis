import { type TValueOf } from '../types/index.ts';
import * as HTTP from './http-groups.ts';

/**
 * HTTP constants, by group: `Headers`, `CorsHeaders`, `HeaderValues`, `Methods`, `Protocols` and `ResultCodes`. Header
 * names, methods and protocols are lowercase. A module namespace: a bundle keeps only the groups it reads.
 */
export { HTTP };

/** An HTTP method from `HTTP.Methods`, in lowercase or uppercase. */
export type THTTPMethod = TValueOf<typeof HTTP.Methods> | Uppercase<TValueOf<typeof HTTP.Methods>>;

/** An HTTP protocol from `HTTP.Protocols`, in lowercase or uppercase. */
export type THTTPProtocol =
  | TValueOf<typeof HTTP.Protocols>
  | Uppercase<TValueOf<typeof HTTP.Protocols>>;

/** A numeric HTTP status code from any class in `HTTP.ResultCodes`. */
export type THTTPResultCode = TValueOf<typeof HTTP.ResultCodes>;
