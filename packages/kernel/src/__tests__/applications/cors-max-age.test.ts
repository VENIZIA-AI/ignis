import type { IApplicationInfo } from '#src/applications/common/index';
import { RESTApplication } from '#src/applications/rest';
import { DurationUnits, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

class CorsApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'cors-max-age-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

const ORIGIN = 'https://app.example';

const preflight = async (opts: { maxAge: { value: number; unit: 'minute' | 'second' } }) => {
  const application = new CorsApplication({
    scope: CorsApplication.name,
    config: {
      path: { base: '/', isStrict: true },
      middlewares: { cors: { enable: true, origin: ORIGIN, maxAge: opts.maxAge } },
    },
  });

  await application['registerDefaultMiddlewares']();

  return application.getServer().request('/echo', {
    method: 'OPTIONS',
    headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
  });
};

describe('cors maxAge is a duration', () => {
  test('it reaches the browser as whole seconds', async () => {
    const response = await preflight({ maxAge: { value: 10, unit: DurationUnits.MINUTE } });

    expect(response.headers.get('access-control-max-age')).toBe('600');
  });

  test('a value already in seconds is sent as it is', async () => {
    const response = await preflight({ maxAge: { value: 86_400, unit: DurationUnits.SECOND } });

    expect(response.headers.get('access-control-max-age')).toBe('86400');
  });
});
