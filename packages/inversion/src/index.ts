import { getError } from './modules/error/app-error.ts';
import { MessageCode } from './modules/error/message-code.ts';

export * from './common/index.ts';
export * from './modules/index.ts';

// Lives in the package entry, the one module every consumer evaluates and the only one
// declared in `sideEffects`: a bundler keeps it, so MessageCode throws ApplicationError in a
// bundle too. `reflect-metadata` is not imported here: a module that calls `Reflect.*Metadata`
// imports it itself, so a browser that only throws an error does not ship it.
MessageCode.useErrorFactory({ factory: getError });
