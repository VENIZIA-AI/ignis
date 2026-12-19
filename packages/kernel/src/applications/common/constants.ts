import type { TConstValue } from '@venizia/ignis-helpers/common';
import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `IArtifactIndex` field names, in registration order. `@venizia/ignis-boot` mirrors these values in its own `ArtifactIndexFields` - boot cannot depend on kernel. */
export class ArtifactIndexFields extends ConstClass {
  static readonly CONFIGURATIONS = 'configurations';
  static readonly DATA_SOURCES = 'dataSources';
  static readonly COMPONENTS = 'components';
  static readonly REPOSITORIES = 'repositories';
  static readonly SERVICES = 'services';
  static readonly CONTROLLERS = 'controllers';
}

/** Union of the `ArtifactIndexFields` values. */
export type TArtifactIndexField = TConstValue<typeof ArtifactIndexFields>;
