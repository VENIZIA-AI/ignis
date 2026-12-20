import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import type { TConstValue } from '#src/common/types/index';

/** What a BullMQ helper is: the QUEUE that jobs are added to, or the WORKER that runs them. */
export class BullQueueRoles {
  static readonly QUEUE = 'queue';
  static readonly WORKER = 'worker';
}

/** What a BullMQ helper uses when its options leave a field out. */
export class BullMQDefaults {
  static readonly NUMBER_OF_WORKER = 1;

  /** How long a worker holds a job's lock: 90 minutes. */
  static readonly LOCK_DURATION: IDuration = { value: 90, unit: DurationUnits.MINUTE };
}

/** Valid BullMQ queue role values. */
export type TBullQueueRole = TConstValue<typeof BullQueueRoles>;
