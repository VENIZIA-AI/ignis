export * from './controller.ts';
export * from './rest.ts';
export * from './rpc.ts';
// `DroppedRouteDecorators` is decorator-migration instrumentation, not re-exported. `getDroppedRouteDecorators` is a
// deliberate `@internal` test seam (see its own doc comment): the one core test that exercises it can only reach it through
// this barrel, since a relative cross-package import trips `rootDir` when core actually compiles.
export { getDroppedRouteDecorators } from './common.ts';
