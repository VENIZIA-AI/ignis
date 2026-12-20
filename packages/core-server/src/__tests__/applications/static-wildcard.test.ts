import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  ControllerTransports,
  type IApplicationConfigs,
  type IApplicationInfo,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: true },
  transports: [ControllerTransports.REST],
};

class StaticApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'static-app', version: '0.0.0', description: 'Static wildcard probe' };
  }

  staticConfigure(): void {}
  preConfigure(): void {}
  postConfigure(): void {}
  setupMiddlewares(): void {}
}

let folder = '';

beforeAll(async () => {
  const made = await mkdtemp(join(process.cwd(), '..', '..', 'tmp', 'static-wildcard-'));
  folder = made;
  await mkdir(join(folder, 'a'), { recursive: true });
  await mkdir(join(folder, 'files', 'a'), { recursive: true });
  await Bun.write(join(folder, 'files', 'a', 'b.txt'), 'UNDER_FILES');
  await Bun.write(join(folder, 'index.html'), 'ROOT');
  await Bun.write(join(folder, 'a', 'b.txt'), 'NESTED');
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

const build = (opts: { restPath?: string }) => {
  const application = new StaticApplication({ scope: 'StaticApplication', config: CONFIGS });
  application.init();
  application.static({ restPath: opts.restPath, folderPath: folder });
  const server = application.getServer();
  server.get('/api/ping', (context) => {
    return context.json({ pong: true });
  });

  return server;
};

describe('static() with a wildcard path', () => {
  test("'/*' serves nested files and leaves a route registered after it reachable", async () => {
    const server = build({});

    const nested = await server.request('/a/b.txt');
    const ping = await server.request('/api/ping');
    const nestedText = await nested.text();
    const pingBody: unknown = await ping.json();

    expect(nestedText).toBe('NESTED');
    expect(pingBody).toEqual({ pong: true });
  });

  test("'/files/*' serves a nested path under the prefix and nothing outside it", async () => {
    const application = new StaticApplication({ scope: 'StaticApplication', config: CONFIGS });
    application.init();
    application.static({ restPath: '/files/*', folderPath: folder });
    const server = application.getServer();

    const nested = await server.request('/files/a/b.txt');
    const missing = await server.request('/files/none.txt');
    const outside = await server.request('/other/a/b.txt');

    // The folder is read under the full request path, so '/files/a/b.txt' is <folder>/files/a/b.txt.
    const nestedText = await nested.text();

    expect(nestedText).toBe('UNDER_FILES');
    expect(missing.status).toBe(404);
    expect(outside.status).toBe(404);
  });

  test('the default router stays on RegExpRouter: no UnsupportedPathError fall back to TrieRouter', async () => {
    const server = build({ restPath: '/public/*' });
    const routerNames: string[] = [];

    for (const path of ['/public', '/public/', '/public/a/b', '/api/ping']) {
      await server.request(path);
      routerNames.push(Reflect.get(server.router, 'activeRouter')?.name ?? 'unresolved');
    }

    expect(routerNames).toEqual(['RegExpRouter', 'RegExpRouter', 'RegExpRouter', 'RegExpRouter']);
  });
});
