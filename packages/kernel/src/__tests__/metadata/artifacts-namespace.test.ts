import { ArtifactIndexHelper } from '#src/applications/artifact-index';
import { service } from '#src/decorators/index';
import {
  ArtifactTypes,
  BindingKey,
  BindingScopes,
  MetadataRegistry,
} from '#src/helpers/inversion/index';
import { describe, expect, test } from 'bun:test';

describe('MetadataRegistry.artifacts', () => {
  test('register records the options and discovers the class once', () => {
    class Probe {}
    const { artifacts } = MetadataRegistry.getInstance();

    artifacts.register({ target: Probe, metadata: { type: ArtifactTypes.SERVICE, order: 3 } });
    artifacts.register({ target: Probe, metadata: { type: ArtifactTypes.SERVICE, order: 4 } });

    expect(artifacts.get({ target: Probe })).toEqual({ type: ArtifactTypes.SERVICE, order: 4 });
    expect(
      artifacts.list().filter((target) => {
        return target === Probe;
      }),
    ).toHaveLength(1);
  });

  test('get and has read own metadata only', () => {
    class Parent {}
    class Child extends Parent {}
    const { artifacts } = MetadataRegistry.getInstance();
    artifacts.register({ target: Parent, metadata: { type: ArtifactTypes.SERVICE } });

    expect(artifacts.has({ target: Parent })).toBe(true);
    expect(artifacts.has({ target: Child })).toBe(false);
    expect(artifacts.get({ target: Child })).toBeUndefined();
  });

  test('list filters by type and by namespace, in decoration order', () => {
    class A {}
    class B {}
    class C {}
    class D {}
    const { artifacts } = MetadataRegistry.getInstance();
    artifacts.register({ target: A, metadata: { type: ArtifactTypes.SERVICE } });
    artifacts.register({ target: B, metadata: { type: ArtifactTypes.COMPONENT } });
    artifacts.register({ target: C, metadata: { type: ArtifactTypes.SERVICE } });
    artifacts.register({
      target: D,
      metadata: {
        type: ArtifactTypes.SERVICE,
        binding: { namespace: 'registryProbeWorkers', key: 'd' },
      },
    });

    const ours: ReadonlyArray<object> = [A, B, C, D];
    const services = artifacts.list({ type: ArtifactTypes.SERVICE });
    expect(
      services.filter((target) => {
        return ours.includes(target);
      }),
    ).toEqual([A, C, D]);
    expect(
      artifacts.list({ namespace: 'services' }).filter((target) => {
        return ours.includes(target);
      }),
    ).toEqual([A, C]);
    expect(artifacts.list({ namespace: 'registryProbeWorkers' })).toEqual([D]);
    expect(
      artifacts.list({ type: ArtifactTypes.SERVICE, namespace: 'registryProbeWorkers' }),
    ).toEqual([D]);
    expect(artifacts.list({ type: 'nothing-uses-this' })).toEqual([]);
    expect(artifacts.list({ namespace: 'nothing-uses-this' })).toEqual([]);
  });

  test('a custom artifact type is queried like a built-in one', () => {
    const emitter = ArtifactTypes.define({
      type: 'registry-probe-emitter',
      namespace: 'registryProbeEmitters',
      scope: BindingScopes.SINGLETON,
    });

    @emitter()
    class OrderEmitter {}

    const { artifacts } = MetadataRegistry.getInstance();
    expect(artifacts.list({ type: 'registry-probe-emitter' })).toEqual([OrderEmitter]);
    expect(artifacts.list({ namespace: 'registryProbeEmitters' })).toEqual([OrderEmitter]);
    expect(artifacts.types()).toContain('registry-probe-emitter');
    expect(artifacts.types()).toContain(ArtifactTypes.SERVICE);
  });

  test('a stereotype decorator registers through artifacts', () => {
    @service()
    class Mailer {}

    const { artifacts } = MetadataRegistry.getInstance();
    expect(artifacts.list({ type: ArtifactTypes.SERVICE })).toContain(Mailer);
    expect(artifacts.get({ target: Mailer })?.type).toBe(ArtifactTypes.SERVICE);
  });

  test('provides accumulates per class, in declaration order', () => {
    class Holder {}
    const { artifacts } = MetadataRegistry.getInstance();
    artifacts.addProvide({
      target: Holder,
      metadata: { methodName: 'first', key: BindingKey.build<unknown>({ key: 'ns.first' }) },
    });
    artifacts.addProvide({
      target: Holder,
      metadata: { methodName: 'second', key: BindingKey.build<unknown>({ key: 'ns.second' }) },
    });

    expect(
      artifacts.provides({ target: Holder }).map((m) => {
        return String(m.key);
      }),
    ).toEqual(['ns.first', 'ns.second']);
    expect(artifacts.provides({ target: class Other {} })).toEqual([]);
  });

  test('list returns a copy, and reset empties the list', () => {
    class Held {}
    const { artifacts } = MetadataRegistry.getInstance();
    const before: ReadonlyArray<object> = artifacts.list();

    try {
      artifacts.register({ target: Held, metadata: { type: ArtifactTypes.SERVICE } });
      expect(artifacts.list()).not.toBe(artifacts.list());

      const snapshot = artifacts.list();
      artifacts.reset();
      expect(artifacts.list()).toEqual([]);
      expect(snapshot).toContain(Held);
    } finally {
      artifacts.reset();

      for (const target of before) {
        const metadata = artifacts.get({ target });

        if (metadata) {
          artifacts.register({ target, metadata });
        }
      }
    }
  });

  test('the discovered index lists custom types in the order their first class was decorated', () => {
    const first = ArtifactTypes.define({
      type: 'registry-probe-first',
      namespace: 'registryProbeFirst',
      scope: BindingScopes.SINGLETON,
    });
    const second = ArtifactTypes.define({
      type: 'registry-probe-second',
      namespace: 'registryProbeSecond',
      scope: BindingScopes.SINGLETON,
    });

    @second()
    class SecondClass {}

    @first()
    class FirstClass {}

    const custom = ArtifactIndexHelper.getInstance().buildDiscoveredIndex().custom ?? {};
    const ours = Object.keys(custom).filter((type) => {
      return type.startsWith('registry-probe-');
    });

    expect(ours.indexOf('registry-probe-second')).toBeLessThan(
      ours.indexOf('registry-probe-first'),
    );
    expect(custom['registry-probe-second']).toContain(SecondClass);
    expect(custom['registry-probe-first']).toContain(FirstClass);
  });
});
