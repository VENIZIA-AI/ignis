import 'reflect-metadata';

import {
  AbstractApplication,
  BaseApplication,
  RESTApplication,
  ServerApplication,
} from '#src/applications/index';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { OpenAPIHono } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';

const buildConfigs = (opts?: Partial<IApplicationConfigs>): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
    ...opts,
  };
};

class ConcreteServerApplication extends ServerApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'server-app', version: '0.0.0', description: 'Server-capable test app' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
  override async initialize(): Promise<void> {}
}

describe('application hierarchy', () => {
  test('BaseApplication -> ServerApplication -> RESTApplication -> AbstractApplication', () => {
    expect(Object.getPrototypeOf(BaseApplication)).toBe(ServerApplication);
    expect(Object.getPrototypeOf(ServerApplication)).toBe(RESTApplication);
    expect(Object.getPrototypeOf(RESTApplication)).toBe(AbstractApplication);
  });

  test('AbstractApplication carries no router or server surface', () => {
    const surface = Object.getOwnPropertyNames(AbstractApplication.prototype);

    expect(surface).not.toContain('getServer');
    expect(surface).not.toContain('getRootRouter');
    expect(surface).not.toContain('getServerHost');
    expect(surface).not.toContain('start');
  });

  test('RESTApplication exposes the router but not the server host', () => {
    const surface = Object.getOwnPropertyNames(RESTApplication.prototype);

    expect(surface).toContain('getServer');
    expect(surface).toContain('getRootRouter');
    expect(surface).not.toContain('start');
    expect(surface).not.toContain('getServerHost');
  });

  test('ServerApplication adds start/stop and the server-host accessors', () => {
    const surface = Object.getOwnPropertyNames(ServerApplication.prototype);

    expect(surface).toContain('start');
    expect(surface).toContain('stop');
    expect(surface).toContain('getServerHost');
    expect(surface).toContain('getServerPort');
    expect(surface).toContain('getServerAddress');
  });

  // The kernel's routers are plain Hono unless the REST controller layer happens to be loaded; the API
  // reference reads `rootRouter.openAPIRegistry`, so a server must not depend on that.
  test('ServerApplication builds both routers itself as OpenAPIHono', () => {
    expect(Object.getOwnPropertyNames(ServerApplication.prototype)).toContain('createRouter');

    const serverApplication = new ConcreteServerApplication({
      scope: 'ConcreteServerApplication',
      config: buildConfigs(),
    });

    expect(serverApplication.getServer()).toBeInstanceOf(OpenAPIHono);
    expect(serverApplication.getRootRouter()).toBeInstanceOf(OpenAPIHono);
    expect(serverApplication.getRootRouter()).not.toBe(serverApplication.getServer());
  });
});
