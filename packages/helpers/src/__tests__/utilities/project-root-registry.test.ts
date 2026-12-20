import { Modular } from '#src/modules/modular/index';
import { ProjectRootRegistry } from '#src/registries/project-root.registry';
import { afterEach, describe, expect, test } from 'bun:test';

describe('ProjectRootRegistry', () => {
  afterEach(() => {
    ProjectRootRegistry.set({ projectRoot: process.cwd() });
  });

  test('set() then getShared() round-trips the value', () => {
    ProjectRootRegistry.set({ projectRoot: '/srv/finance' });
    expect(ProjectRootRegistry.getShared()).toBe('/srv/finance');
  });

  test('shares one globalThis slot with Modular - a purity-restricted host and Modular must agree', () => {
    ProjectRootRegistry.set({ projectRoot: '/srv/finance' });
    expect(Modular.root()).toBe('/srv/finance');

    Modular.setRoot({ projectRoot: '/srv/other' });
    expect(ProjectRootRegistry.getShared()).toBe('/srv/other');
  });
});
