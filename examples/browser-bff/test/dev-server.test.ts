// Vite applies `worker.plugins` to a build only, so the dev server needs IgnisArtifactsVitePlugin in `plugins` too.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

describe('browser-bff on the Vite dev server', () => {
  let server: ViteDevServer;
  let origin: string;

  /** Fetches a module and returns the URL of the import in it that `pattern` finds. */
  const followImport = async (opts: { path: string; pattern: RegExp }): Promise<string> => {
    const response = await fetch(new URL(opts.path, origin));
    const code = await response.text();

    expect(response.status, code).toBe(200);

    const found = code.match(opts.pattern)?.[1];

    expect(found, `no import like ${opts.pattern} in ${opts.path}`).toBeDefined();

    return found ?? '';
  };

  beforeAll(async () => {
    const created = await createServer({
      root: ROOT,
      configFile: `${ROOT}.configs/builders/vite.config.ts`,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0 },
    });
    server = created;
    await server.listen();
    origin = server.resolvedUrls?.local[0] ?? '';
  });

  afterAll(async () => {
    await server.close();
  });

  test('the Worker module leads to the list of decorated classes', async () => {
    const auto = await followImport({
      path: '/src/worker/index.ts?worker_file&type=module',
      pattern: /from "([^"]*\/auto\.js[^"]*)"/,
    });
    const artifacts = await followImport({
      path: auto,
      pattern: /from "([^"]*ignis:artifacts[^"]*)"/,
    });

    const response = await fetch(new URL(artifacts, origin));
    const code = await response.text();

    expect(response.status, code).toBe(200);
    expect(code).toContain('NoteController');
  });
});
