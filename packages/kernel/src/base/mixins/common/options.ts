import type { IConfigurable } from '@venizia/ignis-helpers/common';

/** Options of the registration itself, never of the artifact - what the artifact needs goes on its class. */
export type TMixinOpts<Options extends object = {}> = {
  binding?: { namespace: string; key: string };
  /**
   * Matches `bind()`'s overwrite behavior; false makes a same-key re-registration throw. Unset, it
   * follows `bootChecks.binding.allowOverride`.
   *
   * @default true
   */
  allowOverride?: boolean;
  /** Options passed directly to `instance.configure(options)` during initialization. */
  options?: Options;
};

/** The options a class declares, read from its `IConfigurable`; the default of `Options` on `component()`, `configuration()` and `dataSource()`, so an inline literal is checked against the class. */
export type TOptionsOf<Base> = Base extends IConfigurable<infer Options> ? Options : never;
