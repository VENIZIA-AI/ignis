import type { IDuration } from '#src/common/constants/duration';
import type { IConfigurable } from '#src/common/types/index';
import type { ISecretLease, ISecretRotatable, TSecretRotationHandler } from './lease.ts';
import type { IClock, ITimerAdapter } from './timer.ts';

/** Selects a secret: the `path` of a bundle and optionally one `key` in it. `defaultValue` is returned when the key is absent. */
export interface IGetSecretOptions {
  path: string;
  key?: string;
  defaultValue?: unknown;
}

/** Contract of a secrets provider: cached reads, dynamic leases with rotation handlers, and shutdown. */
export interface ISecretHelper extends IConfigurable {
  /** The string under `key`, or `undefined`. */
  get(opts: { path: string; key: string; defaultValue?: undefined }): Promise<string | undefined>;
  /** The string under `key`, or `defaultValue`. */
  get<TDefault>(opts: {
    path: string;
    key: string;
    defaultValue: TDefault;
  }): Promise<string | TDefault>;
  /** The whole bundle at `path`. */
  get(opts: { path: string; key?: undefined }): Promise<Record<string, string>>;
  /** Where the key may or may not be given: check what you read. */
  get(opts: IGetSecretOptions): Promise<unknown>;
  getBundle(opts: { path: string }): Promise<Record<string, string>>;
  lease(opts: { path: string; key: string }): Promise<ISecretLease>;
  onRotate(handler: TSecretRotationHandler): void;
  registerRotatable(opts: { key: string; target: ISecretRotatable }): void;
  shutdown(): Promise<void>;
}

/** Constructor options of a secrets provider. `clock` and `timers` can be replaced in tests. */
export interface ISecretHelperOptions {
  scope: string;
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
  /**
   * Renew a lease at ttl * ratio; must be within (0, 1].
   *
   * @default 0.66
   */
  renewBeforeRatio?: number;
  clock?: IClock;
  timers?: ITimerAdapter;
}
