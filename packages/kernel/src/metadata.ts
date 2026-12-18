/**
 * How a class is MARKED as an artifact, and nothing about how one is served. 23 KB gzipped against
 * the root barrel's 161 KB, which carries the REST surface and is right to.
 *
 * Listed export by export rather than re-exporting `base/metadata`: a sub-path is a surface someone
 * decided on, not whatever a directory grows into. Weight is a contract, checked by
 * `src/__tests__/bundle/browser-weight.test.ts`.
 */

export {
  component,
  configuration,
  injectable,
  InjectableConfig,
  provide,
  service,
} from '#src/decorators/injectable';
export { datasource, model, repository } from '#src/decorators/persistents/index';

// The stereotype and the transport a browser app needs to declare an IPC controller: neither carries a router or a server.
export { controller } from '#src/decorators/routes/controller';
export { ControllerTransports } from '#src/controllers/common/constants';
export type { TControllerTransport } from '#src/controllers/common/constants';
export type { IIPCControllerMetadata, TControllerMetadata } from '#src/helpers/inversion/index';
export { inject } from '#src/decorators/injectors';
export { ArtifactBindingKey } from '#src/decorators/artifact-keys';

// A group of a package's classes, borrowed by an application - a browser kit defines its groups from here, not from the root barrel.
export { ArtifactGroup } from '#src/applications/artifact-group';
export type { IArtifactGroup, IArtifactIndex } from '#src/applications/common/index';

export { ArtifactNamespaces, BindingNamespaces } from '#src/common/bindings';
export type { TBindingNamespace } from '#src/common/bindings';

/**
 * `CoreBindings` is deliberately NOT here. The namespaces above are the GRAMMAR of a binding key;
 * `CoreBindings` is one application's DICTIONARY (`APPLICATION_SERVER`, `APPLICATION_ROOT_ROUTER`).
 * A sibling framework ships a class of the same name whose `APPLICATION_INSTANCE` is a different
 * string, so shipping ours beside the stereotypes means binding under one key and resolving under
 * another, with nothing failing until run time. It stays on the root barrel.
 */

export { ArtifactTypes, BindingKey, MetadataRegistry } from '#src/helpers/inversion/index';
export type {
  ArtifactRegistry,
  ControllerRegistry,
  DatasourceRegistry,
  GRPCControllerRegistry,
  IArtifactMetadata,
  IArtifactRegistrationOptions,
  ModelRegistry,
  RepositoryRegistry,
  RESTControllerRegistry,
  TBindingScope,
} from '#src/helpers/inversion/index';
