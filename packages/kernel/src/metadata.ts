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
  InjectableUtility,
  provide,
  service,
} from '@/decorators/injectable';
export { datasource, model, repository } from '@/decorators/persistents';

// The stereotype and the transport a browser app needs to declare an IPC controller: neither carries a router or a server.
export { controller } from '@/decorators/routes/controller';
export { ControllerTransports } from '@/controllers/common/constants';
export type { TControllerTransport } from '@/controllers/common/constants';
export type { IIPCControllerMetadata, TControllerMetadata } from '@/helpers/inversion';
export { inject } from '@/decorators/injectors';
export { ArtifactBindingKeys } from '@/decorators/artifact-keys';

// A group of a package's classes, borrowed by an application - a browser kit defines its groups from here, not from the root barrel.
export { ArtifactGroup } from '@/applications/artifact-group';
export type { IArtifactGroup, IArtifactIndex } from '@/applications/common';

export { ArtifactNamespaces, BindingNamespaces } from '@/common/bindings';
export type { TBindingNamespace } from '@/common/bindings';

/**
 * `CoreBindings` is deliberately NOT here. The namespaces above are the GRAMMAR of a binding key;
 * `CoreBindings` is one application's DICTIONARY (`APPLICATION_SERVER`, `APPLICATION_ROOT_ROUTER`).
 * A sibling framework ships a class of the same name whose `APPLICATION_INSTANCE` is a different
 * string, so shipping ours beside the stereotypes means binding under one key and resolving under
 * another, with nothing failing until run time. It stays on the root barrel.
 */

export { ArtifactTypes, BindingKeys, MetadataRegistry } from '@/helpers/inversion';
export type {
  ArtifactRegistry,
  ControllerRegistry,
  DatasourceRegistry,
  GrpcControllerRegistry,
  IArtifactMetadata,
  IArtifactRegistrationOptions,
  ModelRegistry,
  RepositoryRegistry,
  RestControllerRegistry,
  TBindingScope,
} from '@/helpers/inversion';
