import { BindingKey } from '@venizia/ignis-inversion';
import type { IAPIReferenceOptions } from './types.ts';

/** Container keys of the API reference component. */
export class APIReferenceBindingKeys {
  static readonly API_REFERENCE_OPTIONS = BindingKey.build<IAPIReferenceOptions>({
    key: '@app/api-reference/options',
  });
}
