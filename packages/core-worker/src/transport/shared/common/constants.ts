import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';

export const DEFAULT_CHANNEL_NAME = 'ignis.bff';

export const DEFAULT_TIMEOUT: IDuration = { value: 30, unit: DurationUnits.SECOND };

/** Which part this tab plays. `ELECTING` is the brief window before the lock answers. */
export class BFFRoles {
  static readonly ELECTING = 'electing';
  static readonly LEADER = 'leader';
  static readonly FOLLOWER = 'follower';
}

export class ChannelMessageTypes {
  static readonly REQUEST = 'ignis.bff.request';
  static readonly RESPONSE = 'ignis.bff.response';
  static readonly ERROR = 'ignis.bff.error';
}
