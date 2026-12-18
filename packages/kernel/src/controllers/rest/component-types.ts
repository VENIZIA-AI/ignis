import { BindingKey } from '#src/helpers/inversion/index';

/** Options of the REST component. Currently has no keys. */
export interface IRESTComponentConfig {}

/** Binding keys of the REST component. */
export class RESTBindingKeys {
  /** Untyped on purpose: `IRESTComponentConfig` has no fields, so a type would check nothing. */
  static readonly REST_COMPONENT_OPTIONS = BindingKey.build<unknown>({ key: '@app/rest/options' });
}
