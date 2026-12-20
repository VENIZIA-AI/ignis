import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';

/** How long `stop()` waits for the calls of a gRPC port before it aborts them, without `shutdownTimeout`. */
export const DEFAULT_SHUTDOWN_TIMEOUT: IDuration = { value: 10, unit: DurationUnits.SECOND };
