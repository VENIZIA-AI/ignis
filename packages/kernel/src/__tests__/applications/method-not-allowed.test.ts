import type { IApplicationInfo } from '#src/applications/common/index';
import { RESTApplication } from '#src/applications/rest';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { describe, expect, spyOn, test } from 'bun:test';

class MethodNotAllowedApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'method-not-allowed-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const buildServer = async (opts?: { onWarn?: (line: string) => void }) => {
  const application = new MethodNotAllowedApplication({
    scope: MethodNotAllowedApplication.name,
    config: { path: { base: '/', isStrict: true } },
  });

  if (opts?.onWarn) {
    const { onWarn } = opts;
    spyOn(application.logger, 'warn').mockImplementation((...args: unknown[]) => {
      onWarn(String(args[0]));
    });
    // The error handler writes through `log(level, ...)`.
    spyOn(application.logger, 'log').mockImplementation((...args: unknown[]) => {
      if (args[0] === 'warn') {
        onWarn(String(args[1]));
      }
    });
  }

  await application['registerDefaultMiddlewares']();

  const server = application.getServer();
  server.get('/items', (context) => {
    return context.json({ ok: true });
  });
  server.post('/items', (context) => {
    return context.json({ ok: true });
  });
  server.get('/missing-record', () => {
    throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'no such record' });
  });
  server.get('/returned-404', (context) => {
    return context.json({ gone: true }, HTTP.ResultCodes.RS_4.NotFound);
  });

  return server;
};

describe('the default 405', () => {
  test('answers 405 with an Allow header for a path another method serves', async () => {
    const server = await buildServer();

    const response = await server.request('/items', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.MethodNotAllowed);
    expect(response.headers.get('allow')?.split(', ').sort()).toEqual(['GET', 'HEAD', 'POST']);
  });

  test('answers 405 in the JSON envelope of the 404, with the Allow header kept', async () => {
    const server = await buildServer();

    const notAllowed = await server.request('/items', { method: 'DELETE' });
    const notFound = await server.request('/nowhere', { method: 'DELETE' });
    const body = await notAllowed.json();
    const notFoundBody = await notFound.json();

    if (!isRecord(body) || !isRecord(notFoundBody)) {
      throw new Error('an error answer must be a JSON object');
    }

    expect(notAllowed.headers.get('content-type')).toContain('application/json');
    expect(notAllowed.headers.get('allow')).toContain('GET');
    expect(body.statusCode).toBe(HTTP.ResultCodes.RS_4.MethodNotAllowed);
    expect(typeof body.message).toBe('string');
    expect(typeof body.requestId).toBe('string');
    expect(
      Object.keys(body)
        .filter((key) => {
          return key in notFoundBody;
        })
        .sort(),
    ).toEqual(['message', 'requestId', 'statusCode']);
  });

  test('leaves a served method alone', async () => {
    const server = await buildServer();

    const response = await server.request('/items', { method: 'GET' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
  });

  test('keeps a path nothing serves a 404', async () => {
    const server = await buildServer();

    const response = await server.request('/nowhere', { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(response.headers.get('allow')).toBeNull();
  });
});

describe('one request, one log line', () => {
  test('a 405 is logged once, and not as a URL that was not found', async () => {
    const lines: string[] = [];
    const server = await buildServer({
      onWarn: (line) => {
        return lines.push(line);
      },
    });

    const response = await server.request('/items', { method: 'DELETE' });

    expect(response.status).toBe(405);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('URL NOT FOUND');
  });

  test('a route that answers 404 itself is not logged as a URL that was not found', async () => {
    const lines: string[] = [];
    const server = await buildServer({
      onWarn: (line) => {
        return lines.push(line);
      },
    });

    const thrown = await server.request('/missing-record');
    const returned = await server.request('/returned-404');

    expect(thrown.status).toBe(404);
    expect(returned.status).toBe(404);
    expect(
      lines.filter((line) => {
        return line.includes('URL NOT FOUND');
      }),
    ).toHaveLength(0);
  });

  test('an unknown path is logged once, as not found', async () => {
    const lines: string[] = [];
    const server = await buildServer({
      onWarn: (line) => {
        return lines.push(line);
      },
    });

    const response = await server.request('/nowhere');

    expect(response.status).toBe(404);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('URL NOT FOUND');
  });
});
