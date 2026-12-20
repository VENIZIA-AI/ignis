import { SingletonRealm } from '../../singleton-realm.ts';

/** What a read asks before it runs: may the current caller read the models named by these subjects? Throws when not. */
export interface IReadPermissionChecker {
  assertRead(opts: { subjects: ReadonlyArray<string> }): Promise<void>;
}

interface ICheckerSlot {
  checker: IReadPermissionChecker | undefined;
}

/**
 * The slot where an authorization component installs its read check. The data layer asks it once per read, for the
 * models an include reaches, and never imports the authorization code. An empty slot means no check.
 */
export class ReadPermissionRegistry {
  static readonly SINGLETON_REAL_KEY = 'read-permission';

  /** Realm-anchored like the other cross-package registries: the component and the data layer may be different copies of this package. */
  private static slot(): ICheckerSlot {
    return SingletonRealm.resolve({
      key: ReadPermissionRegistry.SINGLETON_REAL_KEY,
      create: (): ICheckerSlot => {
        return { checker: undefined };
      },
    });
  }

  static set(opts: { checker: IReadPermissionChecker }): void {
    this.slot().checker = opts.checker;
  }

  static clear(): void {
    this.slot().checker = undefined;
  }

  static resolve(): IReadPermissionChecker | undefined {
    return this.slot().checker;
  }
}
