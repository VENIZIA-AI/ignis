import { RestApplication } from '@/base/applications/rest';
import type { IApplicationConfigs, IApplicationInfo } from '@/base/applications/common';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

class MethodNotAllowedApplication extends RestApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'method-not-allowed-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

const buildServer = async (opts: { middlewares?: IApplicationConfigs['middlewares'] }) => {
  const application = new MethodNotAllowedApplication({
    scope: MethodNotAllowedApplication.name,
    config: { path: { base: '/', isStrict: true }, middlewares: opts.middlewares },
  });

  await application['registerDefaultMiddlewares']();

  const server = application.getServer();
  server.get('/items', (context) => context.json({ ok: true }));
  server.post('/items', (context) => context.json({ ok: true }));

  return server;
};

describe('configs.middlewares.methodNotAllowed', () => {
  test('left out, a path under another method is a 404, as before', async () => {
    const server = await buildServer({});

    const response = await server.request('/items', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(response.headers.get('allow')).toBeNull();
  });

  test('use: false is the same as left out', async () => {
    const server = await buildServer({ middlewares: { methodNotAllowed: { use: false } } });

    const response = await server.request('/items', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
  });

  test('use: true answers 405 with an Allow header for a path another method serves', async () => {
    const server = await buildServer({ middlewares: { methodNotAllowed: { use: true } } });

    const response = await server.request('/items', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.MethodNotAllowed);
    expect(response.headers.get('allow')?.split(', ').sort()).toEqual(['GET', 'HEAD', 'POST']);
  });

  test('use: true leaves a served method alone', async () => {
    const server = await buildServer({ middlewares: { methodNotAllowed: { use: true } } });

    const response = await server.request('/items', { method: 'GET' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
  });

  test('use: true keeps a path nothing serves a 404', async () => {
    const server = await buildServer({ middlewares: { methodNotAllowed: { use: true } } });

    const response = await server.request('/nowhere', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(response.headers.get('allow')).toBeNull();
  });
});
