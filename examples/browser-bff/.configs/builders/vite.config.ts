import tailwindcss from '@tailwindcss/vite';
import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** Never `new URL(...).pathname` for an alias target: on Windows that yields `/C:/Users/...`, which Vite cannot resolve. */
const fromHere = (relativePath: string): string => {
  return fileURLToPath(new URL(relativePath, import.meta.url));
};

export default defineConfig({
  plugins: [react(), tailwindcss(), IgnisArtifactsVitePlugin.create()],
  resolve: {
    alias: {
      // `~` is the application root, which is what `components.json` points shadcn at.
      '~': fromHere('../../src'),
    },
  },
  // `APP_ENV_PGLITE_DATA_DIR` reaches the Worker as `import.meta.env.APP_ENV_PGLITE_DATA_DIR`.
  envPrefix: ['VITE_', 'APP_ENV_'],
  optimizeDeps: {
    // Vite's dependency pre-bundling mangles PGlite's WASM asset resolution.
    exclude: ['@electric-sql/pglite'],
  },
  // The Worker registers its decorated classes through AutoArtifacts; the plugin builds their list into the bundle.
  // Vite applies `worker.plugins` to a build only: the dev server uses the top-level `plugins` for a Worker too.
  worker: {
    format: 'es',
    plugins: () => {
      return [IgnisArtifactsVitePlugin.create()];
    },
  },
});
