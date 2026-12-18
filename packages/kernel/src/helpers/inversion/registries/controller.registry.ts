import 'reflect-metadata';

import type { IAuthRouteConfig } from '#src/controllers/common/types/index';
import { ControllerTransports } from '#src/controllers/common/constants';
import { MetadataKeys } from '../common/keys.ts';
import type {
  IGRPCControllerMetadata,
  IRESTControllerMetadata,
  IRPCMetadata,
  TControllerMetadata,
} from '../common/types/index.ts';

/** The REST side of the controllers: what a REST controller declared and its routes. */
export class RESTControllerRegistry {
  private readonly controllers: ControllerRegistry;

  constructor(opts: { controllers: ControllerRegistry }) {
    this.controllers = opts.controllers;
  }

  /** The metadata of a REST controller, or of one that names no transport; `undefined` for a gRPC or an IPC controller. */
  metadata(opts: { target: object }): IRESTControllerMetadata | undefined {
    const metadata = this.controllers.metadata(opts);

    if (
      !metadata ||
      metadata.transport === ControllerTransports.GRPC ||
      metadata.transport === ControllerTransports.IPC
    ) {
      return undefined;
    }

    return metadata;
  }

  routes(opts: { target: object }): Map<string | symbol, IAuthRouteConfig> | undefined {
    return Reflect.getMetadata(MetadataKeys.CONTROLLER_REST_ROUTE, opts.target);
  }

  route(opts: { target: object; methodName: string | symbol }): IAuthRouteConfig | undefined {
    return this.routes(opts)?.get(opts.methodName);
  }

  has(opts: { target: object }): boolean {
    const routes = this.routes(opts);

    return routes !== undefined && routes.size > 0;
  }

  addRoute(opts: { target: object; methodName: string | symbol; configs: IAuthRouteConfig }): void {
    const { target, methodName, configs } = opts;

    // Copy-on-write: routes() walks the prototype chain, so a subclass would otherwise mutate the Map its base owns, leaking its routes onto the base and every sibling. Inherited routes stay visible - copied in, base first.
    const routes: Map<string | symbol, IAuthRouteConfig> =
      Reflect.getOwnMetadata(MetadataKeys.CONTROLLER_REST_ROUTE, target) ??
      new Map(this.routes({ target }) ?? []);

    routes.set(methodName, configs);
    Reflect.defineMetadata(MetadataKeys.CONTROLLER_REST_ROUTE, routes, target);
  }
}

/** The gRPC side of the controllers: what a gRPC controller declared and its rpcs. */
export class GRPCControllerRegistry {
  private readonly controllers: ControllerRegistry;

  constructor(opts: { controllers: ControllerRegistry }) {
    this.controllers = opts.controllers;
  }

  /** The metadata of a gRPC controller; `undefined` for any other. */
  metadata(opts: { target: object }): IGRPCControllerMetadata | undefined {
    const metadata = this.controllers.metadata(opts);

    if (metadata?.transport !== ControllerTransports.GRPC) {
      return undefined;
    }

    return metadata;
  }

  rpcs(opts: { target: object }): Map<string | symbol, IRPCMetadata> | undefined {
    return Reflect.getMetadata(MetadataKeys.CONTROLLER_GRPC_ROUTE, opts.target);
  }

  rpc(opts: { target: object; methodName: string | symbol }): IRPCMetadata | undefined {
    return this.rpcs(opts)?.get(opts.methodName);
  }

  has(opts: { target: object }): boolean {
    const rpcs = this.rpcs(opts);

    return rpcs !== undefined && rpcs.size > 0;
  }

  addRPC(opts: { target: object; methodName: string | symbol; configs: IRPCMetadata }): void {
    const { target, methodName, configs } = opts;

    // Copy-on-write, same reason as RESTControllerRegistry.addRoute: rpcs() walks the prototype chain, so mutating the Map it returns would leak a subclass's rpcs onto its base.
    const rpcs: Map<string | symbol, IRPCMetadata> =
      Reflect.getOwnMetadata(MetadataKeys.CONTROLLER_GRPC_ROUTE, target) ??
      new Map(this.rpcs({ target }) ?? []);

    rpcs.set(methodName, configs);
    Reflect.defineMetadata(MetadataKeys.CONTROLLER_GRPC_ROUTE, rpcs, target);
  }
}

/** The controllers: what `@controller` declared, and the routes and rpcs of each transport. */
export class ControllerRegistry {
  readonly rest = new RESTControllerRegistry({ controllers: this });
  readonly grpc = new GRPCControllerRegistry({ controllers: this });

  /** Merged over what the class already reads, so a subclass keeps what its parent declared. */
  setMetadata(opts: { target: object; metadata: TControllerMetadata }): void {
    const { target, metadata } = opts;

    Reflect.defineMetadata(
      MetadataKeys.CONTROLLER,
      Object.assign({}, this.metadata({ target }) ?? {}, metadata),
      target,
    );
  }

  /** Read along the prototype chain, so a subclass reads what its parent declared. */
  metadata(opts: { target: object }): TControllerMetadata | undefined {
    return Reflect.getMetadata(MetadataKeys.CONTROLLER, opts.target);
  }
}
