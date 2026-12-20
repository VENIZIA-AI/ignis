import { BaseApplication } from '#src/applications/index';
import { ArtifactApplication } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

describe('DI registration helpers live on the kernel layer', () => {
  test('ArtifactApplication owns the framework-neutral registration methods', () => {
    const restSurface = Object.getOwnPropertyNames(ArtifactApplication.prototype);
    const baseSurface = Object.getOwnPropertyNames(BaseApplication.prototype);

    const methods = ['component', 'controller', 'service', 'repository', 'dataSource'];

    for (const method of methods) {
      expect(restSurface).toContain(method);
      // Guards against a future regression that copies these back onto BaseApplication - that
      // would defeat the lift (WorkerApplication would then diverge from what BaseApplication runs)
      // while still passing a check that only confirms the method is reachable, not where it lives.
      expect(baseSurface).not.toContain(method);
    }
  });

  test('BaseApplication still exposes every registration method it did before', () => {
    const app = BaseApplication.prototype as unknown as Record<string, unknown>;

    const methods = ['component', 'controller', 'service', 'repository', 'dataSource'];

    for (const method of methods) {
      expect(typeof app[method]).toBe('function');
    }
  });
});
