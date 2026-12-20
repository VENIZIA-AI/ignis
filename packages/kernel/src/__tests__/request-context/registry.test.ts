import { RequestContextRegistry } from '#src/request-context/index';
import { ExecutionModes, type IExecutionFrame } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Context } from 'hono';

/** Stands in for a Hono context - `resolve()` hands back whatever the resolver returned, untouched, so only identity matters here. */
const buildContext = (opts: { marker: string }): Context => {
  return {
    marker: opts.marker,
    req: {},
    get: () => {
      return undefined;
    },
  } as unknown as Context;
};

/**
 * Three states, not two. `undefined` means THERE IS NO REQUEST CONTEXT; a context that exists but
 * carries no user is a different state, reported by that context's own variables. The user-audit
 * enrichers in `@venizia/ignis-connectors` raise a different error for each, so a registry that
 * collapsed them would change behaviour on a security-adjacent path without failing anything.
 */
describe('RequestContextRegistry - an execution frame answers before the resolver', () => {
  const store: { frame?: IExecutionFrame } = {};

  beforeEach(() => {
    globalThis.ignisExecutionRunner = {
      read: () => {
        return store.frame;
      },
      capture: () => {
        return { values: {} };
      },
      run: (opts) => {
        return opts.task();
      },
      runFrame: (opts) => {
        return opts.task();
      },
    };
    RequestContextRegistry.setResolver({
      resolver: () => {
        return buildContext({ marker: 'resolver' });
      },
    });
  });

  afterEach(() => {
    globalThis.ignisExecutionRunner = undefined;
    store.frame = undefined;
    RequestContextRegistry.clearResolver();
  });

  test('a frame with a request answers its request', () => {
    const request = buildContext({ marker: 'frame' });
    store.frame = { mode: ExecutionModes.SCOPED, request, values: {} };

    expect(RequestContextRegistry.resolve()).toBe(request);
  });

  test('a frame whose request is no context answers none', () => {
    store.frame = { mode: ExecutionModes.SCOPED, request: { marker: 'other' }, values: {} };

    expect(RequestContextRegistry.resolve()).toBeUndefined();
  });

  test('a frame without a request answers none, whatever the resolver says', () => {
    store.frame = { mode: ExecutionModes.SCOPED, values: {} };

    expect(RequestContextRegistry.resolve()).toBeUndefined();
  });

  test('outside every frame the resolver answers', () => {
    expect(RequestContextRegistry.resolve()).toBeDefined();
  });
});

describe('RequestContextRegistry - the three states a caller must be able to tell apart', () => {
  afterEach(() => {
    RequestContextRegistry.clearResolver();
  });

  test('state 1a - no resolver installed resolves to undefined', () => {
    expect(RequestContextRegistry.resolve()).toBeUndefined();
  });

  test('state 1b - a resolver that finds no context resolves to undefined, the same answer', () => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return undefined;
      },
    });

    expect(RequestContextRegistry.resolve()).toBeUndefined();
  });

  test('state 2 - a resolver that finds a context hands back that exact object', () => {
    const context = buildContext({ marker: 'live-request' });
    RequestContextRegistry.setResolver({
      resolver: () => {
        return context;
      },
    });

    expect(RequestContextRegistry.resolve()).toBe(context);
  });

  test('clearResolver puts the registry back into state 1a, not into an empty-context state', () => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return buildContext({ marker: 'live' });
      },
    });
    RequestContextRegistry.clearResolver();

    expect(RequestContextRegistry.resolve()).toBeUndefined();
  });

  test('the last resolver installed wins - a second install replaces, never stacks', () => {
    const first = buildContext({ marker: 'first' });
    const second = buildContext({ marker: 'second' });

    RequestContextRegistry.setResolver({
      resolver: () => {
        return first;
      },
    });
    RequestContextRegistry.setResolver({
      resolver: () => {
        return second;
      },
    });

    expect(RequestContextRegistry.resolve()).toBe(second);
  });

  /**
   * The resolver is a live read, not a cached one. Caching the first answer would freeze one
   * request's context for the whole process - every later request would stamp the first request's
   * user, and every test would still pass because the first answer is always correct.
   */
  test('the resolver is called on every resolve, so each request sees its own context', () => {
    const contexts = [buildContext({ marker: 'request-1' }), buildContext({ marker: 'request-2' })];
    let calls = 0;

    RequestContextRegistry.setResolver({
      resolver: () => {
        const context = contexts[calls];
        calls += 1;

        return context;
      },
    });

    expect(RequestContextRegistry.resolve()).toBe(contexts[0]);
    expect(RequestContextRegistry.resolve()).toBe(contexts[1]);
    expect(calls).toBe(2);
  });

  /** A resolver installed and then cleared must not leave the previous one reachable behind it. */
  test('installing, clearing and installing again resolves through the newest resolver only', () => {
    const first = buildContext({ marker: 'first' });
    RequestContextRegistry.setResolver({
      resolver: () => {
        return first;
      },
    });
    RequestContextRegistry.clearResolver();

    const second = buildContext({ marker: 'second' });
    RequestContextRegistry.setResolver({
      resolver: () => {
        return second;
      },
    });

    expect(RequestContextRegistry.resolve()).toBe(second);
  });
});
