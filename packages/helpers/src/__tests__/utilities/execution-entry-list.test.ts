import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseSync } from 'oxc-parser';

/** A call that registers something to be run later. */
const METHODS = new Set([
  'addEventListener',
  'addListener',
  'on',
  'once',
  'prependListener',
  'psubscribe',
  'subscribe',
]);

const SCHEDULERS = new Set([
  'createClientFn',
  'createServerFn',
  'nextTick',
  'queueMicrotask',
  'setImmediate',
  'setInterval',
  'setTimeout',
]);

const SHORT_CIRCUITS = new Set(['&&', '||', '??']);

/** An ESTree node, read without the oxc types: every field is checked where it is used. */
type TNode = { type: string; [key: string]: unknown };

const isNode = (value: unknown): value is TNode => {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
};

const nodeOf = (node: TNode, key: string): TNode | undefined => {
  const value = node[key];

  return isNode(value) ? value : undefined;
};

const nodesOf = (node: TNode, key: string): TNode[] => {
  const value = node[key];

  return Array.isArray(value) ? value.filter(isNode) : [];
};

const childrenOf = (node: TNode): TNode[] => {
  return Object.values(node).flatMap((value) => {
    if (Array.isArray(value)) {
      return value.filter(isNode);
    }

    return isNode(value) ? [value] : [];
  });
};

const isFunction = (node: TNode) => {
  return node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression';
};

const nameOf = (node: TNode | undefined) => {
  return node?.type === 'Identifier' && typeof node.name === 'string' ? node.name : '';
};

const calleeOf = (node: TNode) => {
  const target = nodeOf(node, 'callee');

  if (target?.type === 'Identifier') {
    return nameOf(target);
  }

  return target?.type === 'MemberExpression' ? nameOf(nodeOf(target, 'property')) : '';
};

/** Whether the call hands over something to run: a method needs a function among its arguments, or two of them. */
const isRegistration = (node: TNode) => {
  const name = calleeOf(node);

  if (SCHEDULERS.has(name)) {
    return true;
  }

  const target = nodeOf(node, 'callee');

  if (
    target?.type === 'MemberExpression' &&
    nameOf(nodeOf(target, 'object')) === 'CronJob' &&
    name === 'from'
  ) {
    return true;
  }

  const args = nodesOf(node, 'arguments');

  return METHODS.has(name) && (args.some(isFunction) || args.length > 1);
};

const isFramesCall = (opts: { node: TNode; methods: string[] }) => {
  const { node, methods } = opts;
  const target = nodeOf(node, 'callee');

  if (node.type !== 'CallExpression' || target?.type !== 'MemberExpression') {
    return false;
  }

  return (
    nameOf(nodeOf(target, 'object')) === 'ExecutionFrames' &&
    methods.includes(nameOf(nodeOf(target, 'property')))
  );
};

const isLoopRegistration = (node: TNode) => {
  return node.type === 'ForOfStatement' && node.await === true;
};

/**
 * Whether a body opens a frame itself. What a registration inside it hands over is judged on its own. Not read: a
 * frame skipped by an early return, a `switch` case or a `try` block counts as opened.
 */
const opensFrame = (node: TNode | undefined): boolean => {
  if (!node) {
    return false;
  }

  if (isLoopRegistration(node) || (node.type === 'CallExpression' && isRegistration(node))) {
    return false;
  }

  // A frame opened on one branch only leaves the other unframed.
  if (node.type === 'IfStatement') {
    const otherwise = nodeOf(node, 'alternate');

    return (
      opensFrame(nodeOf(node, 'test')) ||
      (opensFrame(nodeOf(node, 'consequent')) && otherwise !== undefined && opensFrame(otherwise))
    );
  }

  if (node.type === 'ConditionalExpression') {
    return (
      opensFrame(nodeOf(node, 'test')) ||
      (opensFrame(nodeOf(node, 'consequent')) && opensFrame(nodeOf(node, 'alternate')))
    );
  }

  // The right side runs on one outcome of the left only.
  if (node.type === 'LogicalExpression' && SHORT_CIRCUITS.has(String(node.operator))) {
    return opensFrame(nodeOf(node, 'left'));
  }

  return (
    isFramesCall({ node, methods: ['root', 'run'] }) ||
    childrenOf(node).some((child) => {
      return opensFrame(child);
    })
  );
};

/** For each callback an argument hands over, whether it is framed. One passed by name or built by a call is not read. */
const callbacksOf = (node: TNode): boolean[] => {
  if (isFunction(node)) {
    return [opensFrame(nodeOf(node, 'body'))];
  }

  if (isFramesCall({ node, methods: ['listener'] })) {
    return [true];
  }

  if (node.type === 'ObjectExpression') {
    return nodesOf(node, 'properties').flatMap((property) => {
      const value = nodeOf(property, 'value');

      return property.type === 'Property' && value ? callbacksOf(value) : [];
    });
  }

  if (node.type === 'LogicalExpression' || node.type === 'BinaryExpression') {
    const left = nodeOf(node, 'left');
    const right = nodeOf(node, 'right');

    return [...(left ? callbacksOf(left) : []), ...(right ? callbacksOf(right) : [])];
  }

  return [];
};

/** A registration is framed when it hands over at least one framed callback and no unframed one. */
const isFramed = (node: TNode) => {
  if (node.type === 'ForOfStatement') {
    return opensFrame(nodeOf(node, 'body'));
  }

  const callbacks = nodesOf(node, 'arguments').flatMap((item) => {
    return callbacksOf(item);
  });

  return callbacks.length > 0 && callbacks.every(Boolean);
};

/** What the first argument of a registration names: its text, or the property of a `Class.NAME`. */
const eventOf = (node: TNode) => {
  const [first] = nodesOf(node, 'arguments');

  if (first?.type === 'Literal' && typeof first.value === 'string') {
    return first.value;
  }

  return first?.type === 'MemberExpression' ? nameOf(nodeOf(first, 'property')) : '';
};

const scan = (opts: { path: string; text: string }) => {
  const unframed: string[] = [];

  const visit = (node: TNode): void => {
    const isCall = node.type === 'CallExpression' && isRegistration(node);

    if ((isLoopRegistration(node) || isCall) && !isFramed(node)) {
      const key = isCall ? `${calleeOf(node)}(${eventOf(node)})` : 'for await';

      unframed.push(`${opts.path} | ${key}`);
    }

    childrenOf(node).forEach(visit);
  };

  const { program } = parseSync(opts.path, opts.text);

  if (isNode(program)) {
    visit(program);
  }

  return unframed;
};

/**
 * The registrations that open no frame, each with why. Any other listener, timer or hand-off must open one through
 * `ExecutionFrames` in the callback it hands over (`listener` around it, or `root` or `run` in its own body): it
 * would otherwise run with the rights of whoever started it.
 */
const UNFRAMED: Readonly<Record<string, { count: number; reason: string }>> = {
  'core-server/applications/server.ts | on()': {
    count: 1,
    reason: 'process signals: not framed, shutdown runs no request work',
  },
  'core-server/applications/server.ts | setTimeout()': {
    count: 1,
    reason: 'stop timeout the caller awaits',
  },
  'core-server/controllers/grpc/adapter.ts | addEventListener(abort)': {
    count: 1,
    reason: 'internal: forwards the shutdown signal',
  },
  'core-server/controllers/grpc/adapter.ts | on(allowedMethods)': {
    count: 1,
    reason: 'not a registration',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | on(connection)': {
    count: 1,
    reason: 'internal bookkeeping',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | on(error)': {
    count: 1,
    reason: 'logs only',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | on(session)': {
    count: 1,
    reason: 'internal bookkeeping',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | once(aborted)': {
    count: 1,
    reason: 'internal: aborts the call signal',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | once(close)': {
    count: 2,
    reason: 'internal bookkeeping',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | once(error)': {
    count: 1,
    reason: 'a bind failure the caller awaits',
  },
  'core-server/controllers/grpc/native/listener.helper.ts | setTimeout()': {
    count: 1,
    reason: 'stream timeout, internal',
  },
  'core-server/controllers/grpc/native/native.writer.ts | setImmediate()': {
    count: 1,
    reason: 'resets a refused stream',
  },
  'core-server/components/controller/grpc/grpc.component.ts | addEventListener(abort)': {
    count: 1,
    reason: 'internal: the server aborts the shutdown signal in a root frame',
  },
  'core-server/controllers/grpc/timeout.guard.ts | setTimeout()': {
    count: 1,
    reason: 'sets a timeout on the connection',
  },
  'core-server/components/mail/helpers/executors/internal-queue-executor.helper.ts | setTimeout()':
    { count: 2, reason: 'feeds the sequential queue, which hands off' },
  'core-server/components/mail/message/attachment.ts | for await': {
    count: 1,
    reason: 'reads a stream the caller awaits',
  },
  'core-server/components/static-asset/models/base.model.ts | on(principalType)': {
    count: 1,
    reason: 'not a registration',
  },
  'helpers/modules/execution/execution.ts | setTimeout()': {
    count: 2,
    reason: 'timers the caller awaits',
  },
  'helpers/modules/logger/hf/flusher.ts | setImmediate()': {
    count: 1,
    reason: 'yield inside a flush that is already framed',
  },
  'helpers/modules/logger/winston/transports/dgram.transport.ts | on(error)': {
    count: 1,
    reason: 'logs only',
  },
  'helpers/modules/logger/winston/transports/dgram.transport.ts | setImmediate()': {
    count: 1,
    reason: 'internal event of the transport',
  },
  'helpers/modules/network/url/safety/guard.ts | addEventListener(abort)': {
    count: 1,
    reason: 'abort of a lookup the caller awaits',
  },
  'helpers/modules/pool/abstract.ts | setTimeout()': {
    count: 1,
    reason: 'acquire timeout of one waiter',
  },
  'helpers/modules/queue/bullmq/helper.ts | on(error)': { count: 2, reason: 'logs only' },
  'helpers/modules/queue/bullmq/helper.ts | once(end)': {
    count: 1,
    reason: 'internal bookkeeping',
  },
  'helpers/modules/queue/kafka/base.ts | on(BROKER_CONNECT)': {
    count: 1,
    reason: 'client events: not framed, no work of the application',
  },
  'helpers/modules/queue/kafka/base.ts | on(BROKER_DISCONNECT)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/base.ts | on(BROKER_FAILED)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(BROKER_DISCONNECT)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(BROKER_FAILED)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_GROUP_JOIN)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_GROUP_LEAVE)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_GROUP_REBALANCE)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_HEARTBEAT_ERROR)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_LAG)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(CONSUMER_LAG_ERROR)': {
    count: 1,
    reason: 'client events: not framed',
  },
  'helpers/modules/queue/kafka/consumer/consumer.ts | on(STREAM_ERROR)': {
    count: 3,
    reason:
      'two report through reportStreamError, which frames the hook; the third only logs on a stream the consumer throws away, so it runs no user code',
  },
  'helpers/modules/queue/mqtt/helper.ts | on(close)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/queue/mqtt/helper.ts | on(connect)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/queue/mqtt/helper.ts | on(disconnect)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/queue/mqtt/helper.ts | on(error)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/queue/mqtt/helper.ts | subscribe()': {
    count: 1,
    reason: 'acknowledgement of the subscribe: logs only',
  },
  'helpers/modules/redis/abstract.helper.ts | on(connect)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/redis/abstract.helper.ts | on(error)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/redis/abstract.helper.ts | on(ready)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/redis/abstract.helper.ts | on(reconnecting)': {
    count: 1,
    reason: 'connection state: not framed',
  },
  'helpers/modules/redis/abstract.helper.ts | subscribe()': {
    count: 1,
    reason: 'acknowledgement: logs only; an application frames its own message listener',
  },
  'helpers/modules/redis/connection/connection.ts | once(error)': {
    count: 1,
    reason: 'a ready wait the caller awaits',
  },
  'helpers/modules/redis/connection/connection.ts | once(ready)': {
    count: 1,
    reason: 'a ready wait the caller awaits',
  },
  'helpers/modules/redis/connection/connection.ts | setTimeout()': {
    count: 1,
    reason: 'a ready wait the caller awaits',
  },
  'helpers/modules/secret/abstract.helper.ts | setTimeout()': {
    count: 1,
    reason: 'the injected timer; the handler it gets is a framed listener',
  },
  'helpers/modules/socket/socket-io/server/helper.ts | on()': {
    count: 1,
    reason: 'binds the listener made a line above, kept so off can remove it',
  },
  'helpers/modules/socket/socket-io/server/helper.ts | on(error)': {
    count: 3,
    reason: 'Redis errors: log only',
  },
  'helpers/modules/socket/websocket/emitter/helper.ts | on(error)': {
    count: 1,
    reason: 'Redis errors: log only',
  },
  'helpers/modules/socket/websocket/server/helper.ts | on(error)': {
    count: 2,
    reason: 'Redis errors: log only',
  },
  'helpers/modules/execution/cancellation.ts | addEventListener(abort)': {
    count: 1,
    reason: 'forwards the abort of any input, a timer included, as the built-in does',
  },
  'helpers/modules/retry/retry.ts | addEventListener(abort)': {
    count: 1,
    reason: 'abort of work the caller awaits',
  },
  'helpers/modules/retry/retry.ts | setTimeout()': {
    count: 2,
    reason: 'backoff and timeout of work the caller awaits',
  },
  'kernel/datasources/root.ts | setTimeout()': {
    count: 1,
    reason: 'close timeout the caller awaits',
  },
  'kernel/events/event-bus.ts | queueMicrotask()': {
    count: 1,
    reason: 'runs the handler through the hand-off captured at publish',
  },
};

const PACKAGES = join(import.meta.dir, '../../../..');

const unframedRegistrations = async () => {
  const counts: Record<string, number> = {};

  for (const name of ['core-server', 'helpers', 'kernel']) {
    const source = join(PACKAGES, name, 'src');

    const sourcePaths = new Bun.Glob('**/*.{ts,tsx}').scan({ cwd: source });

    for await (const path of sourcePaths) {
      if (path.startsWith('__tests__') || path.includes('socket-io/client')) {
        continue;
      }

      const text = await Bun.file(join(source, path)).text();

      const registrationKeys = scan({ path: `${name}/${path}`, text });

      for (const key of registrationKeys) {
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
  }

  return counts;
};

describe('the listener registrations of the framework', () => {
  test('each opens an execution frame, or is listed with why it does not', async () => {
    const counts = await unframedRegistrations();
    const listed = Object.fromEntries(
      Object.entries(UNFRAMED).map(([key, entry]) => {
        return [key, entry.count];
      }),
    );

    expect(counts).toEqual(listed);
  });

  test('the scan sees an unframed listener, whatever registers it', () => {
    const text = [
      "client.on('message', (message) => handle(message));",
      'queueMicrotask(() => handle());',
      'process.nextTick(handle);',
      'stream.subscribe((value) => handle(value));',
      "client.on('message', (m) => ExecutionFrames.root({ task: () => handle(m) }));",
      "client.on('data', ExecutionFrames.listener({ handler: handle }));",
      "client.on('end', (m) => guard({ task: () => ExecutionFrames.run({ frame, task }) }));",
      // A frame opened on one branch only.
      "client.on('if', (m) => { if (m) { ExecutionFrames.root({ task }); } });",
      "client.on('ternary', (m) => (m ? ExecutionFrames.root({ task }) : handle(m)));",
      "client.on('and', (m) => m && ExecutionFrames.root({ task }));",
      "client.on('or', (m) => m || ExecutionFrames.root({ task }));",
      "client.on('nullish', (m) => m ?? ExecutionFrames.root({ task }));",
      "client.on('both', (m) => { if (m) { ExecutionFrames.root({ task }); } else { ExecutionFrames.run({ frame, task }); } });",
    ].join('\n');

    expect(scan({ path: 'a.ts', text })).toEqual([
      'a.ts | on(message)',
      'a.ts | queueMicrotask()',
      'a.ts | nextTick()',
      'a.ts | subscribe()',
      'a.ts | on(if)',
      'a.ts | on(ternary)',
      'a.ts | on(and)',
      'a.ts | on(or)',
      'a.ts | on(nullish)',
    ]);
  });

  test('a framed listener inside does not frame the listener around it', () => {
    const text = [
      "io.on('connection', (socket) => {",
      "  socket.on('chat', ExecutionFrames.listener({ handler: handle }));",
      "  socket.on('typing', () => ExecutionFrames.root({ task: handle }));",
      '});',
    ].join('\n');

    expect(scan({ path: 'a.ts', text })).toEqual(['a.ts | on(connection)']);
  });

  test('a framed listener around does not frame the listeners inside', () => {
    const text = [
      "io.on('connection', ExecutionFrames.listener({",
      "  handler: (socket) => socket.on('chat', () => handle()),",
      '}));',
      "server.on('open', (socket) => {",
      '  ExecutionFrames.root({ task: handle });',
      "  socket.on('close', () => handle());",
      '});',
    ].join('\n');

    expect(scan({ path: 'a.ts', text })).toEqual(['a.ts | on(chat)', 'a.ts | on(close)']);
  });

  test('every callback handed over is framed on its own', () => {
    const text = [
      'CronJob.from({ onTick: () => handle(), errorHandler: ExecutionFrames.listener({ handler }) });',
      'stream.subscribe(ExecutionFrames.listener({ handler }), (error) => handle(error));',
      "client.on('a', (m) => ExecutionFrames.listener({ handler }));",
      'for await (const m of ExecutionFrames.root({ task: open })) { handle(m); }',
      'for await (const m of messages) { await ExecutionFrames.root({ task: () => handle(m) }); }',
    ].join('\n');

    expect(scan({ path: 'a.ts', text })).toEqual([
      'a.ts | from()',
      'a.ts | subscribe()',
      'a.ts | on(a)',
      'a.ts | for await',
    ]);
  });
});
