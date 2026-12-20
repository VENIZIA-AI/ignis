import { getError } from '#src/modules/error/index';
import { AbstractSecretHelper } from '../abstract.helper.ts';
import type { IClock, ISecretLease, ITimerAdapter } from '../common/index.ts';

/** Secrets provider that serves the current `process.env` entries. Dynamic leases are not supported: `lease()` throws. */
export class SystemEnvHelper extends AbstractSecretHelper {
  constructor(opts: { identifier?: string; clock?: IClock; timers?: ITimerAdapter }) {
    super({
      scope: SystemEnvHelper.name,
      identifier: opts.identifier,
      clock: opts.clock,
      timers: opts.timers,
    });
  }

  protected async fetchRaw() {
    const value: Record<string, string> = {};
    const processEnvEntries = Object.entries(process.env);

    for (const [key, raw] of processEnvEntries) {
      if (raw !== undefined) {
        value[key] = raw;
      }
    }

    return { value };
  }

  protected async renewRaw() {
    return null;
  }

  protected async revokeRaw() {
    // no-op
  }

  override async lease(_opts: { path: string; key: string }): Promise<ISecretLease> {
    throw getError({
      message:
        '[SystemEnvHelper.lease] Dynamic leases are not supported by the system-envs provider',
    });
  }
}
