import AutoArtifacts from '@venizia/ignis-boot/auto';
import { Application } from './application';

const application = new Application({
  scope: 'Application',
  config: {
    path: { base: '/api', isStrict: false },
    artifacts: AutoArtifacts,
    // A hot reload re-evaluates a module, decorating a second class of the same name; in development
    // that is expected, so it warns instead of failing. A production build has no `import.meta.hot`.
    bootChecks: { allowDerivedKeyCollision: import.meta.hot !== undefined },
    // A Worker has no `process.env`, so the error middleware reads its environment from here.
    error: { environment: import.meta.env.MODE },
  },
});

application.init();

// `listen()` answers on `postMessage` instead of a socket. PGlite opens on the first request that needs it
// (`open: { on: 'first-use' }`), so the Worker is listening before the WASM boot starts.
await application.listen();

// Vite hot reload replaces this module without ending the Worker; stopping releases the OPFS lock.
import.meta.hot?.dispose(() => {
  return application.stop();
});
