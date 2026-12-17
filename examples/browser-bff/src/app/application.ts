import {
  BaseRaApplication,
  CoreBindings,
  DefaultRestDataProvider,
  type IApplicationInfo,
  type IAuthProvider,
  type IDataProvider,
  type IRestDataProviderOptions,
  type ValueOrPromise,
} from '@minimaltech/ra-core-infra';
import { BindingKeys, BindingScopes } from '@venizia/ignis-inversion';
import type { I18nProvider } from 'ra-core';
import { BFF_BASE_PATH } from '../bff';

const APPLICATION_INFO: IApplicationInfo = {
  name: 'browser-bff',
  version: '0.0.0',
  description: 'react-admin served by an IGNIS application inside a browser Worker',
};

/** `ra-core-infra` names its keys as plain strings; these are the same strings, typed with what is bound under them. */
const APPLICATION_KEYS = {
  info: BindingKeys.build<IApplicationInfo>({ key: CoreBindings.APPLICATION_INFO }),
  restDataProviderOptions: BindingKeys.build<IRestDataProviderOptions>({
    key: CoreBindings.REST_DATA_PROVIDER_OPTIONS,
  }),
  restDataProvider: BindingKeys.build<IDataProvider>({
    key: CoreBindings.DEFAULT_REST_DATA_PROVIDER,
  }),
  authProvider: BindingKeys.build<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }),
  i18nProvider: BindingKeys.build<I18nProvider>({ key: CoreBindings.DEFAULT_I18N_PROVIDER }),
};

/**
 * `CoreRaApplication` resolves all three providers from the container with a NON-optional `get`, so
 * a key left unbound throws before the first render. This example has no login and no translations,
 * so both are bound to the smallest thing that satisfies the contract rather than to
 * `DefaultAuthProvider`/`DefaultI18nProvider`, which would drag in an auth service and a polyglot
 * catalogue that answer questions the example never asks.
 */
const NO_AUTH_PROVIDER: IAuthProvider = {
  login: () => {
    return Promise.resolve(undefined);
  },
  logout: () => {
    return Promise.resolve(undefined);
  },
  checkAuth: () => {
    return Promise.resolve(undefined);
  },
  checkError: () => {
    return Promise.resolve(undefined);
  },
  getIdentity: () => {
    return Promise.resolve({ id: 'anonymous' });
  },
  getPermissions: () => {
    return Promise.resolve(undefined);
  },
  getRoles: () => {
    return Promise.resolve(new Set<string>());
  },
  refreshToken: () => {
    return Promise.resolve(undefined);
  },
};

/** `options._` is ra-core's own convention for the default text of a missing key. */
const PASSTHROUGH_I18N_PROVIDER: I18nProvider = {
  translate: (key: string, options?: Record<string, unknown>) => {
    const fallback = options?._;

    return typeof fallback === 'string' ? fallback : key;
  },
  changeLocale: () => {
    return Promise.resolve(undefined);
  },
  getLocale: () => {
    return 'en';
  },
};

/**
 * The same container-and-bindings shape a server-backed `ra-core-infra` app uses. Nothing here is
 * BFF-specific: the data provider is the stock `DefaultRestDataProvider` pointed at a normal URL,
 * and `BffFetchBridge.install` is what makes that URL resolve to the Worker instead of the network.
 *
 * That is the point of the example - swapping the backend for an in-browser one costs zero changes
 * to the application wiring.
 */
export class BrowserBffRaApplication extends BaseRaApplication {
  getAppInfo(): ValueOrPromise<IApplicationInfo> {
    return APPLICATION_INFO;
  }

  bindContext(): ValueOrPromise<void> {
    this.bind({ key: APPLICATION_KEYS.info }).toValue(APPLICATION_INFO);

    this.bind({ key: APPLICATION_KEYS.restDataProviderOptions }).toValue({
      url: BFF_BASE_PATH,
      // Matched by EXACT resource name, not by path pattern - `['*']` is a literal, not a
      // wildcard, and every request would then demand a token the Worker never issues. The Worker
      // application registers no authentication component, so every resource belongs here.
      noAuthPaths: ['notes'],
    });

    this.bind({ key: APPLICATION_KEYS.restDataProvider })
      .toProvider(DefaultRestDataProvider)
      .setScope(BindingScopes.SINGLETON);

    this.bind({ key: APPLICATION_KEYS.authProvider }).toValue(NO_AUTH_PROVIDER);
    this.bind({ key: APPLICATION_KEYS.i18nProvider }).toValue(PASSTHROUGH_I18N_PROVIDER);
  }

  override preConfigure(): ValueOrPromise<void> {
    return this.bindContext();
  }
}
