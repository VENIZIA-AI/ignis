import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { Env, Hono, Schema } from 'hono';
import type { TControllerTransport } from '../../../controllers/common/constants.ts';
import type {
  IComponentMixin,
  IControllerMixin,
  IRepositoryMixin,
  IServiceMixin,
  IStaticServeMixin,
} from '../../../mixins/common/index.ts';
import type { IArtifactApplicationConfigs } from '../../artifact-application.ts';
import type { IMiddlewareConfigs } from './middlewares.ts';

/** No `host`/`port`: a browser Worker has neither, and carrying them here made one silently configured with `localhost:3000`. `@venizia/ignis` widens this shape with both - see its `IServerApplicationConfigs`. */
export interface IApplicationConfigs extends IArtifactApplicationConfigs {
  path: {
    base: string;

    /**
     * Whether `/users` and `/users/` are different routes; `false` answers both. Under `false`,
     * declare routes without a trailing slash: a route declared as `/users/` answers neither
     * `/users` nor `/users/`. The type requires it; omitting it at run time means `true`.
     *
     * @default true
     */
    isStrict: boolean;
  };
  requestId?: { isStrict: boolean };
  favicon?: string;

  /** `environment` is the host's ambient environment name. Set it where there is none to read - a browser Worker - so the error middleware can tell "no ambient environment" from "misconfigured". Absent on a server, which reads `process.env.NODE_ENV`. */
  error?: { rootKey?: string; environment?: string };

  /**
   * Controller transports to enable.
   *
   * @default ['rest']
   */
  transports?: TControllerTransport[];

  debug?: {
    /** @default false */
    shouldShowRoutes?: boolean;
  };

  /** The framework installs `cors` (first) and `bodyLimit` (right after the request id). Every other key is typed only: wire it in `setupMiddlewares()`. */
  middlewares?: IMiddlewareConfigs;

  [key: string]: unknown;
}

/** Identity of an application, returned by `getAppInfo()`. Extra keys are allowed. */
export interface IApplicationInfo {
  name: string;
  version: string;
  description: string;
  author?: { name: string; email: string; url?: string };
  [extra: string | symbol]: unknown;
}

/** Exactly what EVERY host implements. `getServerHost`/`getServerPort`/`getServerAddress`/`start`/`stop` are not here on purpose - a browser Worker can implement none of them; they live on `@venizia/ignis`'s `IServerApplication`. */
export interface IApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = Schema,
  BasePath extends string = '/',
> {
  getProjectRoot(): string;
  getProjectConfigs(): IApplicationConfigs;
  getServer(): Hono<AppEnv, AppSchema, BasePath>;
  getRootRouter(): Hono<AppEnv, AppSchema, BasePath>;

  setupMiddlewares(): TValueOrPromise<void>;

  initialize(): TValueOrPromise<void>;
}

/** The REST application contract: `IApplication` plus the component, controller, repository, service and static-serve registration mixins. */
export interface IRESTApplication
  extends
    IApplication,
    IComponentMixin,
    IControllerMixin,
    IRepositoryMixin,
    IServiceMixin,
    IStaticServeMixin {}
