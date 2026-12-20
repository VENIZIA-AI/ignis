import {
  type ICustomMailOptions,
  type IMailQueueExecutor,
  type IMailTransport,
  MailKeys,
  MailQueueExecutorTypes,
  type TMailOptions,
  type TMailQueueExecutorConfig,
} from '#src/components/mail/common/index';
import { MailComponent } from '#src/components/mail/component/index';
import {
  DirectMailExecutorHelper,
  InternalQueueMailExecutorHelper,
} from '#src/components/mail/helpers/index';
import { BindingKey } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { catchError, FakeLogger, FakeMailTransport, MailTestApplication } from './fakes.ts';

/** The component only ever talks to the container (isBound/bind/get), so a bare application stands in for a full one; the transport is bound through the `custom` provider, so no SMTP peer is needed. */
const buildComponent = (opts: {
  mailOptions?: TMailOptions | null;
  queueConfig?: TMailQueueExecutorConfig | Record<string, unknown> | null;
  transport?: FakeMailTransport;
}) => {
  const container = new MailTestApplication({ scope: 'MailComponentTest' });
  const transport = opts.transport ?? new FakeMailTransport();

  if (opts.mailOptions !== null) {
    container
      .bind({ key: MailKeys.MAIL_OPTIONS })
      .toValue(
        opts.mailOptions ?? { provider: 'custom', config: transport, from: 'sender@example.com' },
      );
  }

  if (opts.queueConfig !== null) {
    // The same key, untyped: some tests bind a config the type refuses on purpose.
    container
      .bind({
        key: BindingKey.build<unknown>({ key: String(MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG) }),
      })
      .toValue(opts.queueConfig ?? { type: 'direct' });
  }

  const component = new MailComponent(container);
  const fakeLogger = new FakeLogger();
  Reflect.set(component, 'logger', fakeLogger);

  return { container, component, transport, fakeLogger, stopHooks: container.stopHooks };
};

describe('MailComponent - stop', () => {
  test('the stop hooks close the executor, then the transport', async () => {
    const { component, transport, stopHooks } = buildComponent({
      queueConfig: { type: 'internal-queue', options: { identifier: 'component-stop' } },
    });

    await component.configure();

    expect(
      stopHooks.map((entry) => {
        return entry.identifier;
      }),
    ).toEqual(['mail.queue-executor.close', 'mail.transport.close']);

    for (const entry of stopHooks) {
      await entry.hook();
    }

    expect(transport.closeCallCount).toBe(1);
  });
});

describe('MailComponent - wiring', () => {
  test('binds the transport instance, the executor and every declared service', async () => {
    const { container, component, transport } = buildComponent({});

    await component.configure();

    expect(container.get<IMailTransport>({ key: MailKeys.MAIL_TRANSPORT_INSTANCE })).toBe(
      transport,
    );
    expect(container.get({ key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE })).toBeInstanceOf(
      DirectMailExecutorHelper,
    );

    // Class bindings are asserted by presence: `bun test` does not resolve the decorator flags two `extends` hops away, so container.instantiate() of an @inject'ed class is not exercisable in this runtime.
    const keys = [
      MailKeys.MAIL_SERVICE,
      MailKeys.MAIL_TEMPLATE_ENGINE,
      MailKeys.MAIL_VERIFICATION_CODE_GENERATOR,
      MailKeys.MAIL_VERIFICATION_TOKEN_GENERATOR,
      MailKeys.MAIL_VERIFICATION_DATA_GENERATOR,
      MailKeys.MAIL_TRANSPORT_PROVIDER,
      MailKeys.MAIL_QUEUE_EXECUTOR_PROVIDER,
    ];

    for (const key of keys) {
      expect(container.isBound({ key })).toBe(true);
    }
  });

  test('the internal-queue executor config is honoured', async () => {
    const { container, component } = buildComponent({
      queueConfig: { type: 'internal-queue', options: { identifier: 'component-queue' } },
    });

    await component.configure();

    const executor = container.get<InternalQueueMailExecutorHelper>({
      key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE,
    });

    expect(executor).toBeInstanceOf(InternalQueueMailExecutorHelper);
    await executor.close();
  });

  test('missing mail options fail loudly', async () => {
    const { component } = buildComponent({ mailOptions: null });

    const error = await catchError(() => {
      return component.configure();
    });

    expect(error.message).toContain('Mail options not configured');
  });

  /** `application.component(MailComponent, { options })` hands the entry to `configure()`; with no key bound, that must be enough. */
  test('options given at registration stand in for the binding', async () => {
    const { container, component, transport } = buildComponent({ mailOptions: null });

    await component.configure({
      provider: 'custom',
      config: transport,
      from: 'sender@example.com',
    });

    expect(container.get<IMailTransport>({ key: MailKeys.MAIL_TRANSPORT_INSTANCE })).toBe(
      transport,
    );
  });

  test('an UNBOUND queue executor config falls back to the direct executor', async () => {
    const { container, component } = buildComponent({ queueConfig: null });

    await component.configure();

    expect(container.get({ key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE })).toBeInstanceOf(
      DirectMailExecutorHelper,
    );
  });

  test('configuring twice is idempotent - the transport instance is not rebuilt', async () => {
    const { container, component, transport } = buildComponent({});

    await component.configure();
    const firstTransport = container.get<IMailTransport>({ key: MailKeys.MAIL_TRANSPORT_INSTANCE });
    const firstExecutor = container.get<IMailQueueExecutor>({
      key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE,
    });
    const firstOptions = container.get<TMailOptions>({ key: MailKeys.MAIL_OPTIONS });

    await component.configure();
    // A second call CARRYING options must not swap them under the transport already built.
    await component.configure({ provider: 'custom', config: transport, from: 'late@example.com' });

    expect(container.get<IMailTransport>({ key: MailKeys.MAIL_TRANSPORT_INSTANCE })).toBe(
      firstTransport,
    );
    expect(container.get<IMailQueueExecutor>({ key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE })).toBe(
      firstExecutor,
    );
    expect(container.get<TMailOptions>({ key: MailKeys.MAIL_OPTIONS })).toBe(firstOptions);
  });
});

describe('MailComponent - confidentiality', () => {
  test('the SMTP password is never written to the logs', async () => {
    const mailOptions: ICustomMailOptions & { auth: { user: string; pass: string } } = {
      provider: 'custom',
      config: new FakeMailTransport(),
      from: 'sender@example.com',
      auth: { user: 'mailer', pass: 'super-secret-pass' },
    };
    const { component, fakeLogger } = buildComponent({ mailOptions });

    await component.configure();

    const logged = fakeLogger.lines.join('\n');
    expect(logged).not.toContain('super-secret-pass');
  });

  test('the redis password of a bullmq queue config is never written to the logs', async () => {
    const { component, fakeLogger } = buildComponent({
      queueConfig: {
        type: 'direct',
        bullmq: {
          redis: {
            getClient: () => {
              return { options: { password: 'super-secret-redis' } };
            },
            duplicateClient: () => {
              return {};
            },
          },
          queue: { identifier: 'mail', name: 'mail' },
          mode: 'both',
        },
      },
    });

    await component.configure();

    const logged = fakeLogger.lines.join('\n');
    expect(logged).not.toContain('super-secret-redis');
  });
});

describe('TMailQueueExecutorConfig', () => {
  test('each variant requires the options its executor needs, and direct takes none', () => {
    const direct: TMailQueueExecutorConfig = { type: MailQueueExecutorTypes.DIRECT };
    const internal: TMailQueueExecutorConfig = {
      type: MailQueueExecutorTypes.INTERNAL_QUEUE,
      options: { identifier: 'mail' },
    };

    // @ts-expect-error the internal queue needs its options
    const missingOptions: TMailQueueExecutorConfig = {
      type: MailQueueExecutorTypes.INTERNAL_QUEUE,
    };

    // @ts-expect-error the direct executor takes no options
    const directWithOptions: TMailQueueExecutorConfig = {
      type: MailQueueExecutorTypes.DIRECT,
      options: { identifier: 'mail' },
    };

    expect([direct.type, internal.type, missingOptions.type, directWithOptions.type]).toHaveLength(
      4,
    );
  });
});
