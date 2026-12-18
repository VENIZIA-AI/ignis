import { type IDuration } from '#src/common/constants/duration';
import { getError } from '#src/modules/error/index';
import { Modular } from '#src/modules/modular/index';
import { AbstractSecretHelper } from '../abstract.helper.ts';
import type { IClock, ISecretLease, ITimerAdapter } from '../common/index.ts';

/** The part of `@dotenvx/dotenvx` this helper calls: `config` loads and decrypts the vault file. */
interface IDotenvxModule {
  config(opts: {
    path: string;
    DOTENV_KEY?: string;
    overload: boolean;
  }): { parsed?: Record<string, string> } | undefined;
}

/** Options for `DotenvVaultHelper`. `dotenvKey` is the decryption key passed to dotenvx when set. */
export interface IDotenvVaultHelperOptions {
  /** @default '.env.vault' */
  path?: string;
  dotenvKey?: string;
  identifier?: string;
  /**
   * TTL of the get/getBundle cache.
   *
   * @default { value: 5, unit: DurationUnits.MINUTE }
   */
  cacheTTL?: IDuration;
  /** Renamed `cacheTTL`: the old key is refused at compile time only. */
  cacheTTLSeconds?: never;
  /** Renamed `cacheTTL` (was `cacheTtlSeconds`): refused at compile time only. */
  cacheTtlSeconds?: never;
  clock?: IClock;
  timers?: ITimerAdapter;
  /** Injection seam for tests; production decrypts via @dotenvx/dotenvx. */
  decode?: (opts: { path: string; dotenvKey?: string }) => Record<string, string>;
}

/** Secrets provider that decrypts a dotenv vault file with `@dotenvx/dotenvx` and serves its entries. Dynamic leases are not supported: `lease()` throws. */
export class DotenvVaultHelper extends AbstractSecretHelper {
  private readonly path: string;
  private readonly dotenvKey?: string;
  private readonly decode?: IDotenvVaultHelperOptions['decode'];

  constructor(opts: IDotenvVaultHelperOptions) {
    super({
      scope: DotenvVaultHelper.name,
      identifier: opts.identifier,
      cacheTTL: opts.cacheTTL,
      clock: opts.clock,
      timers: opts.timers,
    });
    this.path = opts.path ?? '.env.vault';
    this.dotenvKey = opts.dotenvKey;
    this.decode = opts.decode;
  }

  protected async fetchRaw() {
    if (this.decode) {
      return { value: this.decode({ path: this.path, dotenvKey: this.dotenvKey }) };
    }

    const dotenvx = await Modular.load<IDotenvxModule>({ module: '@dotenvx/dotenvx' });
    const result = dotenvx.config({
      path: this.path,
      ...(this.dotenvKey ? { DOTENV_KEY: this.dotenvKey } : {}),
      overload: true,
    });
    const parsed = result?.parsed ?? {};

    return { value: parsed };
  }

  protected async renewRaw() {
    return null;
  }

  protected async revokeRaw() {
    return;
  }

  override async lease(_opts: { path: string; key: string }): Promise<ISecretLease> {
    throw getError({
      message:
        '[DotenvVaultHelper.lease] Dynamic leases are not supported by the dotenv-vault provider',
    });
  }
}
