import { BindingKeys } from '@/helpers/inversion';
import { ArtifactTypes, BindingScopes, MetadataRegistry } from '@/helpers/inversion';
import { service } from '@/base/metadata';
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

    const services = artifacts.list({ type: ArtifactTypes.SERVICE });
    expect(services.filter((t) => [A, C, D].includes(t as never))).toEqual([A, C, D]);
    expect(
      artifacts.list({ namespace: 'services' }).filter((t) => [A, B, C, D].includes(t as never)),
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
});
