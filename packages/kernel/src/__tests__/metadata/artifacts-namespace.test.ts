import { ArtifactIndexHelper } from '@/base/applications/artifact-index';
import { service } from '@/base/metadata';
import { ArtifactTypes, BindingKeys, BindingScopes, MetadataRegistry } from '@/helpers/inversion';
import { describe, expect, test } from 'bun:test';

describe('MetadataRegistry.artifacts', () => {
  test('register records the options and discovers the class once', () => {
    class Probe {}
    const { artifacts } = MetadataRegistry.getInstance();

    artifacts.register({ target: Probe, metadata: { type: ArtifactTypes.SERVICE, order: 3 } });
    artifacts.register({ target: Probe, metadata: { type: ArtifactTypes.SERVICE, order: 4 } });

    expect(artifacts.get({ target: Probe })).toEqual({ type: ArtifactTypes.SERVICE, order: 4 });
    expect(artifacts.list().filter((target) => target === Probe)).toHaveLength(1);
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
    expect(services.filter((target) => ours.includes(target))).toEqual([A, C, D]);
    expect(
      artifacts.list({ namespace: 'services' }).filter((target) => ours.includes(target)),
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
      metadata: { methodName: 'first', key: BindingKeys.build<unknown>({ key: 'ns.first' }) },
    });
    artifacts.addProvide({
      target: Holder,
      metadata: { methodName: 'second', key: BindingKeys.build<unknown>({ key: 'ns.second' }) },
    });

    expect(artifacts.provides({ target: Holder }).map((m) => String(m.key))).toEqual([
      'ns.first',
      'ns.second',
    ]);
    expect(artifacts.provides({ target: class Other {} })).toEqual([]);
  });

  test('the flat members answer from the same store until they are removed', () => {
    class Shared {}
    const registry = MetadataRegistry.getInstance();
    registry.setArtifactMetadata({ target: Shared, metadata: { type: ArtifactTypes.SERVICE } });
    registry.addDiscoveredArtifact({ target: Shared });

    expect(registry.artifacts.get({ target: Shared })?.type).toBe(ArtifactTypes.SERVICE);
    expect(registry.getDiscoveredArtifacts()).toEqual(registry.artifacts.list());
  });

  test('getInstance refuses a registry made by a copy without artifacts', () => {
    const anchor = Symbol.for(`@venizia/ignis-kernel:${MetadataRegistry.SINGLETON_REAL_KEY}`);
    const real = Reflect.get(globalThis, anchor);
    Reflect.set(globalThis, anchor, {});

    try {
      expect(() => MetadataRegistry.getInstance()).toThrow('Two versions of @venizia/ignis-kernel');
    } finally {
      Reflect.set(globalThis, anchor, real);
    }

    expect(MetadataRegistry.getInstance().artifacts).toBeDefined();
  });

  test('addDiscoveredArtifact discovers a class that has no metadata of its own', () => {
    class Bare {}
    const registry = MetadataRegistry.getInstance();
    registry.addDiscoveredArtifact({ target: Bare });
    registry.addDiscoveredArtifact({ target: Bare });

    expect(registry.getDiscoveredArtifacts().filter((target) => target === Bare)).toHaveLength(1);
    expect(registry.artifacts.has({ target: Bare })).toBe(false);
  });

  test('getDiscoveredArtifacts returns a copy, and clearDiscoveredArtifacts empties the list', () => {
    class Held {}
    const registry = MetadataRegistry.getInstance();
    const before: ReadonlyArray<object> = registry.getDiscoveredArtifacts();

    try {
      registry.addDiscoveredArtifact({ target: Held });
      expect(registry.getDiscoveredArtifacts()).not.toBe(registry.getDiscoveredArtifacts());

      const snapshot = registry.getDiscoveredArtifacts();
      registry.clearDiscoveredArtifacts();
      expect(registry.getDiscoveredArtifacts()).toEqual([]);
      expect(snapshot).toContain(Held);
    } finally {
      registry.clearDiscoveredArtifacts();
      before.forEach((target) => registry.addDiscoveredArtifact({ target }));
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
    const ours = Object.keys(custom).filter((type) => type.startsWith('registry-probe-'));

    expect(ours.indexOf('registry-probe-second')).toBeLessThan(
      ours.indexOf('registry-probe-first'),
    );
    expect(custom['registry-probe-second']).toContain(SecondClass);
    expect(custom['registry-probe-first']).toContain(FirstClass);
  });
});
