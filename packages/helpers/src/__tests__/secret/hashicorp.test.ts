import { getError } from '#src/modules/error/index';
import type { IExecutionRunner } from '#src/modules/execution/index';
import { LogFormat } from '#src/modules/logger/index';
import { VaultAuthMethods } from '#src/modules/secret/common/index';
import type { IClock, ITimerAdapter, TTimerHandle } from '#src/modules/secret/common/index';
import { HashiCorpVaultHelper } from '#src/modules/secret/hashicorp/hashicorp.helper';
import { afterEach, describe, expect, test } from 'bun:test';

/** Routes captured log calls through the REAL formatter, so the test proves the raw error object (with its enumerable `config.headers['X-Vault-Token']`) is redacted by the logger's deep-inspect path before reaching a sink. */
const formatLogArgs = ([message, ...args]: unknown[]) => {
  return LogFormat.message({ message: String(message), args });
};

const makeCapturingLogger = () => {
  const messages: string[] = [];

  const record = (...args: unknown[]) => {
    messages.push(formatLogArgs(args));
  };

  const sink: Record<string, unknown> = {
    debug: record,
    info: record,
    warn: record,
    error: record,
    fatal: record,
  };

  sink['for'] = () => {
    return sink;
  };

  return { messages, sink };
};

/** A node-vault transport failure: an AxiosError-like object whose enumerable `config` carries the live token and AppRole secret - logging it raw would deep-inspect and leak both. */
const leakyTransportError = () => {
  const data: Record<string, unknown> = {};
  data['secret_id'] = 'secret-approle';

  return Object.assign(new Error('transport failed'), {
    config: {
      headers: { 'X-Vault-Token': 'secret-tok' },
      data,
    },
  });
};

class ManualClock implements IClock {
  current = 0;
  now() {
    return this.current;
  }
}

/** Fires every registered timer on demand instead of waiting. */
class ManualTimers implements ITimerAdapter {
  private handlers = new Map<TTimerHandle, () => void>();
  private seq = 0;
  delays: number[] = [];
  set(handler: () => void, ms: number): TTimerHandle {
    const handle = ++this.seq;
    this.handlers.set(handle, handler);
    this.delays.push(ms);

    return handle;
  }

  clear(handle: TTimerHandle) {
    this.handlers.delete(handle);
  }

  get pendingCount() {
    return this.handlers.size;
  }

  /** The armed handlers, kept armed: a test fires one after the helper cleared it, as a timer already due would. */
  takeHandlers() {
    return [...this.handlers.values()];
  }

  async fireAll() {
    const pending = [...this.handlers.values()];
    this.handlers.clear();

    for (const handler of pending) {
      handler();
    }

    await Promise.resolve();
    await Promise.resolve();
  }
}

/** Minimal stand-in for the node-vault client surface the provider uses. */
const fakeClient = (opts?: { tokenRenewSelfBehavior?: 'succeed' | 'fail' }) => {
  // node-vault responses carry snake_case wire fields (lease_id, lease_duration, client_token, ttl, renewable); built via bracket assignment so the literal keys never appear as bare identifiers.
  const dynamicSecretRead: Record<string, unknown> = {
    data: { username: 'v-user-1', password: 'v-pass-1' },
    renewable: true,
  };
  dynamicSecretRead['lease_id'] = 'database/creds/role/L1';
  dynamicSecretRead['lease_duration'] = 30;

  const reads: Record<string, unknown> = {
    'secret/data/app': { data: { data: { APP_ENV_X: 'kv-value' } } },
    'database/creds/role': dynamicSecretRead,
  };

  const calls = { approleLogin: 0, tokenRenewSelf: 0, tokenLookupSelf: 0 };
  let tokenRenewSelfBehavior = opts?.tokenRenewSelfBehavior ?? 'succeed';

  const client = {
    token: '',
    calls,
    setTokenRenewSelfBehavior(behavior: 'succeed' | 'fail') {
      tokenRenewSelfBehavior = behavior;
    },
    async read(path: string) {
      return reads[path];
    },
    async write() {
      const result: Record<string, unknown> = {};
      result['lease_duration'] = 30;

      return result;
    },
    async approleLogin() {
      calls.approleLogin += 1;
      const auth: Record<string, unknown> = {};
      auth['client_token'] = 't1';
      auth['lease_duration'] = 100;
      auth['renewable'] = true;

      return { auth };
    },
    async tokenLookupSelf() {
      calls.tokenLookupSelf += 1;
      // TOKEN-method tests authenticate with a static token; report it as non-renewable so scheduleTokenRenewal() stays a no-op and no real setTimeout leaks past the test.
      const data: Record<string, unknown> = {};
      data['ttl'] = 0;
      data['renewable'] = false;

      return { data };
    },
    async tokenRenewSelf() {
      calls.tokenRenewSelf += 1;

      if (tokenRenewSelfBehavior === 'fail') {
        throw new Error('renew rejected');
      }

      const auth: Record<string, unknown> = {};
      auth['lease_duration'] = 100;
      auth['renewable'] = true;

      return { auth };
    },
  };

  return client;
};

describe('HashiCorpVaultHelper', () => {
  test('getBundle unwraps KV v2 .data.data', async () => {
    const provider = new HashiCorpVaultHelper({
      endpoint: 'http://vault',
      auth: { method: VaultAuthMethods.TOKEN, token: 't' },
      client: fakeClient(),
    });
    await provider.configure();
    const result = await provider.getBundle({ path: 'secret/data/app' });
    expect(result).toEqual({
      APP_ENV_X: 'kv-value',
    });
  });

  test('lease reads a dynamic secret with its lease metadata', async () => {
    const provider = new HashiCorpVaultHelper({
      endpoint: 'http://vault',
      auth: { method: VaultAuthMethods.TOKEN, token: 't' },
      client: fakeClient(),
    });
    await provider.configure();
    const lease = await provider.lease({
      path: 'database/creds/role',
      key: 'datasources.postgres',
    });
    expect(lease.value).toEqual({ username: 'v-user-1', password: 'v-pass-1' });
    expect(lease.leaseId).toBe('database/creds/role/L1');
    expect(lease.renewable).toBe(true);
    await provider.shutdown();
  });

  describe('token self-renewal', () => {
    test('renewable app-role token schedules renewal and firing the timer renews in place', async () => {
      const clock = new ManualClock();
      const timers = new ManualTimers();
      const client = fakeClient();
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        clock,
        timers,
      });
      await provider.configure();
      expect(client.calls.approleLogin).toBe(1);
      expect(timers.pendingCount).toBe(1);

      await timers.fireAll();

      expect(client.calls.tokenRenewSelf).toBe(1);
      expect(client.calls.approleLogin).toBe(1); // no re-auth needed
      expect(timers.pendingCount).toBe(1); // rescheduled from the renewed TTL
    });

    test('rejected tokenRenewSelf triggers re-authentication via login()', async () => {
      const clock = new ManualClock();
      const timers = new ManualTimers();
      const client = fakeClient({ tokenRenewSelfBehavior: 'fail' });
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        clock,
        timers,
      });
      await provider.configure();
      expect(client.calls.approleLogin).toBe(1);

      await timers.fireAll();

      expect(client.calls.tokenRenewSelf).toBe(1);
      expect(client.calls.approleLogin).toBe(2); // re-authenticated
      expect(timers.pendingCount).toBe(1); // rescheduled from the re-auth's TTL
    });

    test('transport failures never leak the live token or secret_id into logs', async () => {
      const timers = new ManualTimers();
      const leaky = leakyTransportError();
      let approleCalls = 0;
      const client = {
        token: '',
        async read() {
          return {};
        },
        async write() {
          return {};
        },
        async approleLogin() {
          approleCalls += 1;

          if (approleCalls === 1) {
            const auth: Record<string, unknown> = {};
            auth['client_token'] = 't1';
            auth['lease_duration'] = 100;
            auth['renewable'] = true;

            return { auth };
          }

          throw leaky; // re-auth during the failed renewal also fails with a leaky error
        },
        async tokenRenewSelf() {
          throw leaky;
        },
        async tokenLookupSelf() {
          return { data: {} };
        },
      };
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        timers,
      });
      await provider.configure();

      const { messages, sink } = makeCapturingLogger();
      (provider as unknown as { logger: unknown }).logger = sink;

      await timers.fireAll();

      const joined = messages.join('\n');
      expect(messages.length).toBeGreaterThan(0);
      expect(joined).not.toContain('secret-tok');
      expect(joined).not.toContain('secret-approle');
    });

    test('token renewal recovers via bounded retry when renew and re-auth both fail once', async () => {
      const timers = new ManualTimers();
      let approleCalls = 0;
      let renewCalls = 0;

      const okAuth = () => {
        const auth: Record<string, unknown> = {};
        auth['client_token'] = 't1';
        auth['lease_duration'] = 100;
        auth['renewable'] = true;

        return { auth };
      };

      const client = {
        token: '',
        async read() {
          return {};
        },
        async write() {
          return {};
        },
        async approleLogin() {
          approleCalls += 1;

          // #1 = configure login (ok); #2 = re-auth during the first failed renewal (transient blip).
          if (approleCalls === 2) {
            throw new Error('re-auth blip');
          }

          return okAuth();
        },
        async tokenRenewSelf() {
          renewCalls += 1;

          if (renewCalls === 1) {
            throw new Error('renew blip');
          }

          const auth: Record<string, unknown> = {};
          auth['lease_duration'] = 100;
          auth['renewable'] = true;

          return { auth };
        },
        async tokenLookupSelf() {
          return { data: {} };
        },
      };
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        timers,
      });
      await provider.configure();
      expect(timers.pendingCount).toBe(1);

      // First fire: renew throws AND re-auth throws -> a bounded retry must be scheduled, not a dead end.
      await timers.fireAll();
      expect(renewCalls).toBe(1);
      expect(approleCalls).toBe(2);
      expect(timers.pendingCount).toBe(1);

      // Second fire (the retry): tokenRenewSelf now succeeds and the token renews in place.
      await timers.fireAll();
      expect(renewCalls).toBe(2);
      expect(timers.pendingCount).toBe(1);

      await provider.shutdown();
      expect(timers.pendingCount).toBe(0);
    });

    test('token renewal retries wait 1 s, double each time and stop growing at 60 s', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        timers,
      });
      await provider.configure();

      const down = async () => {
        throw getError({ message: 'vault unreachable' });
      };

      client.tokenRenewSelf = down;
      client.approleLogin = down;

      for (let i = 0; i < 9; i += 1) {
        await timers.fireAll();
      }

      expect(timers.delays.slice(1)).toEqual([
        1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000,
      ]);
      await provider.shutdown();
    });

    test('shutdown clears the token timer so it never fires', async () => {
      const clock = new ManualClock();
      const timers = new ManualTimers();
      const client = fakeClient();
      const provider = new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client,
        clock,
        timers,
      });
      await provider.configure();
      expect(timers.pendingCount).toBe(1);

      await provider.shutdown();
      expect(timers.pendingCount).toBe(0);

      await timers.fireAll();
      expect(client.calls.tokenRenewSelf).toBe(0);
    });
  });

  describe('token timer limits and shutdown', () => {
    const SETTLE = async () => {
      for (let i = 0; i < 10; i += 1) {
        await Promise.resolve();
      }
    };

    const helperOf = (opts: { client: ReturnType<typeof fakeClient>; timers: ManualTimers }) => {
      return new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: VaultAuthMethods.APP_ROLE, roleId: 'r', secretId: 's' },
        client: opts.client,
        timers: opts.timers,
      });
    };

    const loginAnswer = (opts: { leaseDuration: number }) => {
      const auth: Record<string, unknown> = {};
      auth['client_token'] = 't1';
      auth['lease_duration'] = opts.leaseDuration;
      auth['renewable'] = true;

      return { auth };
    };

    const deferred = <Value>() => {
      let resolve: (value: Value) => void = () => {};

      let reject: (reason: unknown) => void = () => {};

      const promise = new Promise<Value>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
      });

      return { promise, resolve, reject };
    };

    test('a token lease above what setTimeout honours is held at its limit, not fired after 1 ms', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();

      client.approleLogin = async () => {
        return loginAnswer({ leaseDuration: 4_000_000 });
      };

      await helperOf({ client, timers }).configure();

      expect(timers.delays).toEqual([2_147_483_647]);
    });

    test('a token lease so short it would fire at once waits at least 1 s', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();

      client.approleLogin = async () => {
        return loginAnswer({ leaseDuration: 1 });
      };

      await helperOf({ client, timers }).configure();

      expect(timers.delays).toEqual([1000]);
    });

    test('shutdown while tokenRenewSelf is pending arms no timer when it answers', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const pending = deferred<{ auth: Record<string, unknown> }>();
      const provider = helperOf({ client, timers });
      await provider.configure();

      client.tokenRenewSelf = () => {
        return pending.promise;
      };

      await timers.fireAll();
      await provider.shutdown();
      pending.resolve(loginAnswer({ leaseDuration: 100 }));
      await SETTLE();

      expect(timers.pendingCount).toBe(0);
    });

    test('shutdown while the fallback login is pending arms no timer and makes no second login', async () => {
      const timers = new ManualTimers();
      const client = fakeClient({ tokenRenewSelfBehavior: 'fail' });
      const pending = deferred<ReturnType<typeof loginAnswer>>();
      const provider = helperOf({ client, timers });
      await provider.configure();

      let logins = 0;

      client.approleLogin = () => {
        logins += 1;

        return pending.promise;
      };

      await timers.fireAll();
      await provider.shutdown();
      pending.resolve(loginAnswer({ leaseDuration: 100 }));
      await SETTLE();

      expect(logins).toBe(1);
      expect(timers.pendingCount).toBe(0);
    });

    test('shutdown while the fallback login is pending: when it rejects, no retry is armed', async () => {
      const timers = new ManualTimers();
      const client = fakeClient({ tokenRenewSelfBehavior: 'fail' });
      const pending = deferred<ReturnType<typeof loginAnswer>>();
      const provider = helperOf({ client, timers });
      await provider.configure();

      client.approleLogin = () => {
        return pending.promise;
      };

      await timers.fireAll();
      await provider.shutdown();
      pending.reject(new Error('vault unreachable'));
      await SETTLE();

      expect(timers.pendingCount).toBe(0);
    });

    test('shutdown while tokenRenewSelf is pending: when it fails, nothing is logged about re-authenticating', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const pending = deferred<{ auth: Record<string, unknown> }>();
      const provider = helperOf({ client, timers });
      await provider.configure();

      client.tokenRenewSelf = () => {
        return pending.promise;
      };

      const { messages, sink } = makeCapturingLogger();
      Reflect.set(provider, 'logger', sink);

      await timers.fireAll();
      await provider.shutdown();
      messages.length = 0;
      pending.reject(new Error('renew rejected'));
      await SETTLE();

      expect(messages).toEqual([]);
    });

    test('a timer that fires after shutdown does nothing', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const provider = helperOf({ client, timers });
      await provider.configure();
      const handlers = timers.takeHandlers();
      await provider.shutdown();

      for (const handler of handlers) {
        handler();
      }

      await SETTLE();

      expect(client.calls.tokenRenewSelf).toBe(0);
    });

    test('shutdown while tokenRenewSelf is pending: when it fails, no login is made and no retry is armed', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const pending = deferred<{ auth: Record<string, unknown> }>();
      const provider = helperOf({ client, timers });
      await provider.configure();
      const loginsBefore = client.calls.approleLogin;

      client.tokenRenewSelf = () => {
        return pending.promise;
      };

      await timers.fireAll();
      await provider.shutdown();
      pending.reject(new Error('renew rejected'));
      await SETTLE();

      expect(client.calls.approleLogin).toBe(loginsBefore);
      expect(timers.pendingCount).toBe(0);
    });

    test('shutdown while the first login is pending arms no timer', async () => {
      const timers = new ManualTimers();
      const client = fakeClient();
      const pending = deferred<ReturnType<typeof loginAnswer>>();

      client.approleLogin = () => {
        return pending.promise;
      };

      const provider = helperOf({ client, timers });

      const configured = provider.configure();
      await SETTLE();
      await provider.shutdown();
      pending.resolve(loginAnswer({ leaseDuration: 100 }));
      await configured;

      expect(timers.pendingCount).toBe(0);
    });

    describe('with an execution runner installed', () => {
      const before = globalThis.ignisExecutionRunner;

      afterEach(() => {
        globalThis.ignisExecutionRunner = before;
      });

      test('the token timer callback runs in a root frame of its own', async () => {
        const calls: string[] = [];
        const runner: IExecutionRunner = {
          read: () => {
            return { mode: 'scoped', userId: undefined, values: {} };
          },
          capture: () => {
            return { values: {} };
          },
          run: (options) => {
            calls.push(`run ${options.mode}`);

            return options.task();
          },
          runFrame: (options) => {
            calls.push(`frame ${options.frame.mode}`);

            return options.task();
          },
        };
        globalThis.ignisExecutionRunner = runner;

        const timers = new ManualTimers();
        const client = fakeClient({ tokenRenewSelfBehavior: 'fail' });
        const provider = helperOf({ client, timers });
        await provider.configure();
        expect(calls).toEqual([]);

        // The renewal timer: a frame of its own.
        client.approleLogin = async () => {
          throw new Error('vault unreachable');
        };

        await timers.fireAll();
        await SETTLE();

        expect(calls).toEqual(['frame scoped']);

        // The retry timer the failed login armed: another.
        await timers.fireAll();
        await SETTLE();

        expect(calls).toEqual(['frame scoped', 'frame scoped']);
        await provider.shutdown();
      });
    });
  });

  test('invalid auth configuration surfaces as an ApplicationError, not a raw ZodError', () => {
    expect(() => {
      return new HashiCorpVaultHelper({
        endpoint: 'http://vault',
        auth: { method: 'nope' } as any,
        client: fakeClient(),
      });
    }).toThrow(/Invalid Vault auth configuration/);
  });
});
