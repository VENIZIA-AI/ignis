import { BindingKey } from '@venizia/ignis-inversion';
import type { IServerInfoOptions } from './types.ts';

/** Container keys of the server info component. */
export class ServerInfoBindingKeys {
  static readonly SERVER_INFO_OPTIONS = BindingKey.build<IServerInfoOptions>({
    key: '@app/server-info/options',
  });
}
