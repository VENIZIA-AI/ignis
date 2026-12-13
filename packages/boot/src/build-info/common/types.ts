import type { TBuildInfoRecord } from '@venizia/ignis-helpers/core';

/**
 * What `BuildInfoResolver.resolve()` returns and `BuildInfoStamp.define()` bakes in: the stamp the health check
 * reports, plus `frameworks`, the installed version of each `@venizia/*` package the application depends on.
 */
export type TBuildStamp = TBuildInfoRecord & { frameworks: Record<string, string> };
