import { BindingKey, Container } from '@venizia/ignis-inversion';
import type { DataProvider } from 'ra-core';
import { BFF_BASE_PATH } from '../bff';
import { FetchDataProvider } from './data-provider';

/** The bindings of the page, typed with what is bound under them. */
export class BrowserBindingKeys {
  static readonly DATA_PROVIDER = BindingKey.build<DataProvider>({
    namespace: 'browser-bff',
    key: 'dataProvider',
  });
}

/**
 * The container of the page: an IGNIS container with its bindings, the same shape a server application has.
 * Nothing here is BFF-specific: the data provider is plain `fetch` pointed at a normal URL, and
 * `BFFFetchBridge.install` is what makes that URL resolve to the Worker instead of the network.
 *
 * That is the point of the example - swapping the backend for an in-browser one costs zero changes
 * to the page wiring.
 */
export class BrowserContainer extends Container {
  constructor() {
    super({ scope: BrowserContainer.name });

    this.bind({ key: BrowserBindingKeys.DATA_PROVIDER }).toValue(
      FetchDataProvider.build({ baseURL: BFF_BASE_PATH }),
    );
  }
}
