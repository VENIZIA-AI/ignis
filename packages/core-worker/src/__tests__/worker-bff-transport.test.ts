import { describe, expect, spyOn, test } from 'bun:test';
import assert from 'node:assert';
import path from 'node:path';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { WorkerBFFTransport } from '#src/transport/worker';
import type {
  IBFFErrorEnvelope,
  IBFFRequestEnvelope,
  IBFFResponseEnvelope,
} from '#src/envelope/common/index';
import { Rejection } from '@venizia/dev-configs/testing';
import { Spawn } from '@venizia/dev-configs/testing';

type TMessageListener = (event: MessageEvent) => void;

/**
 * `fetch()` chains two `await`s (`rewriteToSyntheticOrigin`, then `encodeRequest`) before it ever
 * calls `postMessage` - a single microtask tick is not enough to observe the post. A macrotask
 * always runs after the microtask queue has fully drained, regardless of how many `await` levels
 * are stacked ahead of it, which is what makes this reliable instead of tick-counting.
 */
const flushMicrotasks = (): Promise<void> => {
  return new Promise((resolve) => {
    return setTimeout(resolve, 0);
  });
};

/**
 * Answers what a promise DID within a window, so a test can assert "this settled" without hanging
 * on a defect whose whole symptom is that it never settles - a plain `await` on that promise is the
 * one thing that cannot observe it.
 */
const settleWithin = async (opts: {
  task: Promise<unknown>;
  timeoutMs: number;
}): Promise<'resolved' | 'rejected' | 'pending'> => {
  const { task, timeoutMs } = opts;

  return Promise.race([
    task.then(
      () => {
        return 'resolved' as const;
      },
      () => {
        return 'rejected' as const;
      },
    ),
    new Promise<'pending'>((resolve) => {
      return setTimeout(() => {
        return resolve('pending');
      }, timeoutMs);
    }),
  ]);
};

/**
 * A Worker-shaped stub, not a real `Worker` thread: `WorkerBFFTransport` only ever calls
 * `addEventListener`/`removeEventListener`/`postMessage` on it, so this is the minimal surface that
 * lets a test control both sides of the exchange directly - post a request in, inspect what was
 * sent, then answer with a response or error envelope on demand.
 */
class FakeWorker {
  readonly posted: unknown[] = [];
  private readonly listeners = new Map<string, Set<TMessageListener>>();

  addEventListener(type: string, listener: TMessageListener): void {
    const set = this.listeners.get(type) ?? new Set<TMessageListener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: TMessageListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  listenerCount(): number {
    let total = 0;
    const listenersValues = this.listeners.values();

    for (const listeners of listenersValues) {
      total += listeners.size;
    }

    return total;
  }

  /** Simulates the worker answering back - `WorkerApplication.listen()`'s side of this exchange. */
  respond(data: IBFFResponseEnvelope | IBFFErrorEnvelope): void {
    const event = { data } as MessageEvent;
    const listenersList = this.listeners.get('message') ?? [];

    for (const listener of listenersList) {
      listener(event);
    }
  }

  /** Simulates the worker thread itself dying - the `error` event, not a message. */
  crash(fields: Record<string, unknown> = {}): void {
    const event = Object.assign(new Event('error'), fields);
    const listenersList = this.listeners.get('error') ?? [];

    for (const listener of listenersList) {
      listener(event as any);
    }
  }

  /**
   * Simulates ONE posted message failing to deserialise on the page - not the worker dying. The
   * event carries no id, so nothing in it says which request lost its answer.
   */
  failOneMessageDeserialisation(): void {
    const event = new Event('messageerror');
    const listenersList = this.listeners.get('messageerror') ?? [];

    for (const listener of listenersList) {
      listener(event as any);
    }
  }
}

describe('WorkerBFFTransport', () => {
  test('resolves a Response when the worker posts back a matching response envelope', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({ worker: worker as any });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });

    // Give `fetch()` a tick to post the encoded request before answering it.
    await flushMicrotasks();
    expect(worker.posted).toHaveLength(1);
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    // Proves `BFF_SYNTHETIC_ORIGIN` is applied - the caller built the request against
    // `http://example.test`, never `http://ignis.internal`.
    expect(sentEnvelope.url).toBe('http://ignis.internal/hello');

    worker.respond({
      id: sentEnvelope.id,
      status: 200,
      headers: [['content-type', 'application/json']],
      body: new TextEncoder().encode(JSON.stringify({ ok: true })).buffer as ArrayBuffer,
    });

    const response = await fetchPromise;
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual({ ok: true });
  });

  test('rejects with an ApplicationError when the worker posts back an error envelope', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({ worker: worker as any });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/boom') });

    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    const errorEnvelope: IBFFErrorEnvelope = {
      id: sentEnvelope.id,
      statusCode: 500,
      error: { text: 'deliberate failure', code: 'core.system_error', args: {} },
    };
    worker.respond(errorEnvelope);

    await Rejection.expect({ task: fetchPromise, message: 'deliberate failure' });
  });

  test('ignores a message whose id does not match the in-flight request', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({ worker: worker as any });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });

    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    // A foreign / stale reply must not settle this call.
    worker.respond({
      id: 'not-the-right-id',
      status: 200,
      headers: [],
      body: new ArrayBuffer(0),
    });

    worker.respond({
      id: sentEnvelope.id,
      status: 204,
      headers: [],
    });

    const response = await fetchPromise;
    expect(response.status).toBe(204);
  });

  test('rejects when the worker itself errors before answering', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({ worker: worker as any });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });

    await flushMicrotasks();
    worker.crash();

    let caught: unknown;

    try {
      await fetchPromise;
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeDefined();
  });

  test('times out rather than hanging forever when nothing ever answers', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 20, unit: DurationUnits.MILLISECOND },
    });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });

    let caught: unknown;

    try {
      await fetchPromise;
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeDefined();
    expect(ApplicationError.isApplicationError(caught) ? caught.message : String(caught)).toContain(
      'Timed out',
    );
  });

  test('rejects with the status code the worker sent, not a fabricated 400', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/boom') });

    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    // An error envelope is only ever produced when something escaped Hono's `onError` - the
    // 500-class failures a UI must not classify as its own bad request and retry.
    worker.respond({
      id: sentEnvelope.id,
      statusCode: 503,
      error: { text: 'upstream unavailable', code: 'core.system_error', args: {} },
    });

    let caught: unknown;

    try {
      await fetchPromise;
    } catch (error) {
      caught = error;
    }

    assert(ApplicationError.isApplicationError(caught));
    expect(caught.statusCode).toBe(503);
  });

  test('buffers the caller body once, not once per hop', async () => {
    const bufferSpy = spyOn(Request.prototype, 'arrayBuffer');

    try {
      const worker = new FakeWorker();
      const transport = new WorkerBFFTransport({
        worker: worker as any,
        timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
      });

      const request = new Request('http://example.test/notes', {
        method: 'POST',
        body: JSON.stringify({ title: 'a note' }),
      });

      const fetchPromise = transport.fetch({ request });
      await flushMicrotasks();

      const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;
      expect(new TextDecoder().decode(sentEnvelope.body)).toBe('{"title":"a note"}');

      // A 10 MB upload must cost 10 MB on the UI thread, not 20: an origin rewrite that rebuilds
      // the Request reads the body a second time for nothing.
      expect(bufferSpy).toHaveBeenCalledTimes(1);

      worker.respond({ id: sentEnvelope.id, status: 204, headers: [] });
      await fetchPromise;
    } finally {
      bufferSpy.mockRestore();
    }
  });

  test('honours an AbortSignal instead of making the caller wait out the timeout', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const controller = new AbortController();
    const fetchPromise = transport.fetch({
      request: new Request('http://example.test/slow', { signal: controller.signal }),
    });

    await flushMicrotasks();
    controller.abort();

    const result = await settleWithin({ task: fetchPromise, timeoutMs: 100 });
    expect(result).toBe('rejected');
  });

  test('honours a signal that aborts while the body is still being buffered', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const controller = new AbortController();
    const fetchPromise = transport.fetch({
      request: new Request('http://example.test/upload', {
        method: 'POST',
        body: 'x'.repeat(1024),
        signal: controller.signal,
      }),
    });

    // Aborted in the same turn, before `encodeRequest` has resolved: an `abort` listener attached
    // after the fact never fires, so this is the window a re-read has to cover.
    controller.abort();

    const result = await settleWithin({ task: fetchPromise, timeoutMs: 100 });
    expect(result).toBe('rejected');
    expect(worker.posted).toHaveLength(0);
  });

  test('rejects rather than hanging forever when the response envelope cannot be decoded', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });

    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    // 999 is outside 200-599, so `new Response(body, { status })` throws a `RangeError` - the same
    // shape a malformed header tuple gives. Teardown must not run before the settle, or the throw
    // leaves the promise with no timer, no listener and no answer.
    let dispatchError: unknown;

    try {
      worker.respond({ id: sentEnvelope.id, status: 999, headers: [] });
    } catch (error) {
      dispatchError = error;
    }

    const result = await settleWithin({ task: fetchPromise, timeoutMs: 100 });
    expect(result).toBe('rejected');
    // The decode failure belongs to the request that caused it, not to the page's error handler.
    expect(dispatchError).toBeUndefined();
  });

  test('one failed deserialisation does not reject the other in-flight requests', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const first = transport.fetch({ request: new Request('http://example.test/one') });
    const second = transport.fetch({ request: new Request('http://example.test/two') });

    await flushMicrotasks();
    expect(worker.posted).toHaveLength(2);

    // Exactly one message failed to deserialise. Nothing says it was either of these two, and both
    // are about to be answered normally.
    worker.failOneMessageDeserialisation();

    const [firstEnvelope, secondEnvelope] = worker.posted as IBFFRequestEnvelope[];
    worker.respond({
      id: firstEnvelope!.id,
      status: 200,
      headers: [],
      body: new TextEncoder().encode('one').buffer as ArrayBuffer,
    });
    worker.respond({
      id: secondEnvelope!.id,
      status: 200,
      headers: [],
      body: new TextEncoder().encode('two').buffer as ArrayBuffer,
    });

    const result2 = await first;
    const result = await result2.text();
    expect(result).toBe('one');
    const result4 = await second;
    const result3 = await result4.text();
    expect(result3).toBe('two');
  });

  test('close() detaches from the worker and fails what was still in flight', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const fetchPromise = transport.fetch({ request: new Request('http://example.test/hello') });
    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    transport.close();

    const result = await settleWithin({ task: fetchPromise, timeoutMs: 100 });
    expect(result).toBe('rejected');

    // Detached: a late answer must not reach a listener that is no longer there.
    expect(worker.listenerCount()).toBe(0);
    worker.respond({ id: sentEnvelope.id, status: 200, headers: [] });
  });

  test('a crashed worker rejects every in-flight request, after the grace window', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const first = transport.fetch({ request: new Request('http://example.test/one') });
    const second = transport.fetch({ request: new Request('http://example.test/two') });

    await flushMicrotasks();
    worker.crash();

    // Longer than `WORKER_ERROR_GRACE_MS`: an `error` event does not prove the worker is dead, so
    // the requests are held briefly in case it still answers. Nothing answers here, so both fail.
    const result = await settleWithin({ task: first, timeoutMs: 500 });
    expect(result).toBe('rejected');
    const result2 = await settleWithin({ task: second, timeoutMs: 500 });
    expect(result2).toBe('rejected');
  });

  /**
   * The reason the grace window exists. A synchronous throw in the worker fires `error` while the
   * worker keeps serving, and its genuine answer lands a moment later - rejecting on the event
   * alone reported a committed write as failed and then dropped the real response.
   */
  test('an answer arriving after an error event still settles its request', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });

    const inFlight = transport.fetch({ request: new Request('http://example.test/one') });

    await flushMicrotasks();
    const sentEnvelope = worker.posted[0] as IBFFRequestEnvelope;

    worker.crash();
    worker.respond({ id: sentEnvelope.id, status: 204, headers: [] });

    const result = await inFlight;
    expect(result.status).toBe(204);
  });
});

/**
 * `crypto.randomUUID` is exposed only in a SECURE CONTEXT. `WorkerApplication` documents that and
 * refuses the API for its request ids; the page half of the same channel must hold the same rule,
 * or a plain-http LAN origin throws on the transport's first line and the BFF looks dead.
 */
// From this file, not `process.cwd()`: `bun test` may start anywhere.
const TRANSPORT_SOURCE = path.resolve(__dirname, '..', 'transport', 'worker.ts');

/** The last JSON line a child printed - the logger writes its own lines around it. */
const lastJSONLine = (opts: { output: string }): string => {
  return (
    opts.output
      .split('\n')
      .filter((line) => {
        return line.startsWith('{');
      })
      .at(-1) ?? '{}'
  );
};

describe('WorkerBFFTransport outside a secure context', () => {
  // A fresh process with `crypto.randomUUID` removed BEFORE anything loads - what a page on a
  // plain-http LAN origin gets. The id generator is chosen once, at import, so removing the method
  // afterwards would leave the native path running and prove nothing.
  test('request ids come from getRandomValues and still read as RFC 9562 v4', () => {
    const script = `
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
      let draws = 0;
      const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
      globalThis.crypto.getRandomValues = array => { draws += 1; return getRandomValues(array); };
      const { WorkerBFFTransport } = await import('${TRANSPORT_SOURCE}');
      const posted = [];
      const worker = { addEventListener() {}, removeEventListener() {}, postMessage(message) { posted.push(message); } };
      const transport = new WorkerBFFTransport({ worker, timeout: { value: 5, unit: 'second' } });
      transport.fetch({ request: new Request('http://example.test/one') }).catch(() => {});
      transport.fetch({ request: new Request('http://example.test/two') }).catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 20));
      console.log(JSON.stringify({ ids: posted.map(envelope => envelope.id), draws }));
      process.exit(0);
    `;
    const run = Spawn.syncBounded({
      cmd: [process.execPath, '-e', script],
      stderr: 'pipe',
    });
    const report: { ids: Array<string>; draws: number } = JSON.parse(
      lastJSONLine({ output: run.stdout.toString() }),
    );

    expect(report.ids).toHaveLength(2);

    for (const id of report.ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }

    expect(report.ids[0]).not.toBe(report.ids[1]);
    expect(report.draws).toBeGreaterThan(0);
  });
});

describe('WorkerBFFTransport - a malformed answer', () => {
  const answer = async (opts: {
    build: (id: string) => unknown;
  }): Promise<{ task: Promise<Response> }> => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });
    const task = transport.fetch({ request: new Request('http://example.test/hello') });
    await flushMicrotasks();
    const sent = worker.posted[0] as IBFFRequestEnvelope;
    worker.respond(opts.build(sent.id) as IBFFResponseEnvelope);

    return { task };
  };

  test('an error envelope with no error body rejects at once', async () => {
    const { task } = await answer({
      build: (id) => {
        return { id, statusCode: 500, error: undefined };
      },
    });

    await Rejection.expect({
      task,
      message: 'Failed to decode the error envelope',
    });
  });

  test('a response envelope with no status rejects at once', async () => {
    const { task } = await answer({
      build: (id) => {
        return { id, headers: [] };
      },
    });

    await Rejection.expect({
      task,
      message: 'Failed to decode the response envelope',
    });
  });

  test('error args that are no record are left out', async () => {
    const { task } = await answer({
      build: (id) => {
        return { id, statusCode: 422, error: { text: 'bad input', args: ['x'] } };
      },
    });
    let caught: unknown;

    try {
      await task;
    } catch (error) {
      caught = error;
    }

    expect(ApplicationError.isApplicationError(caught) && caught.normalized.args).toEqual({});
    expect(ApplicationError.isApplicationError(caught) && caught.statusCode).toBe(422);
  });

  test('the rejection after a worker error names the message, file, line and column', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerBFFTransport({
      worker: worker as any,
      timeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
    });
    const task = transport.fetch({ request: new Request('http://example.test/hello') });
    await flushMicrotasks();
    worker.crash({ message: 'boom', filename: 'w.js', lineno: 3, colno: 7 });

    await Rejection.expect({ task, message: 'boom (w.js:3:7)' });
  });
});
