import { RouterFactories } from '#src/applications/router-factory';

/**
 * Run by `router-factory.test.ts` in a fresh process, where nothing else has registered the OpenAPI
 * layer: prints whether it is registered before and after the REST controller module loads.
 */
const before = RouterFactories.isOpenAPIRegistered();

await import('#src/controllers/rest/abstract');

const after = RouterFactories.isOpenAPIRegistered();

console.log(JSON.stringify({ before, after }));
