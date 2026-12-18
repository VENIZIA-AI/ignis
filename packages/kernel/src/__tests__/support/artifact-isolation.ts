import { MetadataRegistry } from '#src/helpers/inversion/index';
import { afterEach, beforeEach } from 'bun:test';

/** The decorated-class list is process-wide: a class a test decorates would reach `registerDiscoveredArtifacts` in the next test file. */
export class ArtifactIsolation {
  /** Call at the top of a test file: each test leaves the list as it found it. */
  static install(): void {
    let before: ReadonlyArray<object> = [];

    beforeEach(() => {
      before = MetadataRegistry.getInstance().artifacts.list();
    });

    afterEach(() => {
      const { artifacts } = MetadataRegistry.getInstance();
      artifacts.reset();

      for (const target of before) {
        const metadata = artifacts.get({ target });

        if (metadata) {
          artifacts.register({ target, metadata });
        }
      }
    });
  }
}
