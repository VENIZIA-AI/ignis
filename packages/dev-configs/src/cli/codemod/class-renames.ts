import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { CodemodFile } from './files';
import { CLIOutput } from '../../common/cli-output';

const USAGE = `Usage: devz codemod class-renames [paths...] [--write [--all] | --check] [--reverse]

Renames the exports IGNIS renamed, at the import and at every use in the file: the zod schemas and types renamed
with the naming rules (such as trackableHeaders to TrackableHeadersSchema), and the classes RetryHelper
and RetryUtility (@venizia/ignis-helpers) become Retry (with its members executeWithRetry, executeWithRetryUntil,
computeBackoffDelayMs and isRetryTimeoutError renamed run, until, delayOf and isTimeout), CredentialHelper and CredentialUtility
become CredentialHash, RejectionHelper and RejectionUtility become Rejection, SpawnHelper and SpawnUtility become Spawn
(@venizia/dev-configs/testing), and the other public classes named Utility lose the word (RedactUtility is Redact, and so on),
with the members that repeated their class name shortened. One table, in this file; a later rename adds a row.

It reads TypeScript files (.ts, .tsx, .mts, .cts): a named import or re-export from the package that owns
the class is renamed, and so is each use of the name it brought in (an aliased import, "Old as Alias", keeps
its alias and changes only the imported name). A namespace import's member ("ns.Old") is renamed too. A .js,
.cjs or .mjs file is not read, and neither is "import('pkg').Old": edit those by hand. A property or method that
has the same name as a class is left alone.

  --write    write the changed files (without it, nothing is written); it needs a path, or --all
  --all      with --write and no path: rewrite every source file under the working directory
  --check    dry run that exits 1 while a file would change (for CI)
  --reverse  rename back, for a downgrade to 0.5.0 (run it while 0.5.1 is still installed; it keeps the names 0.5.0 introduced)
  --help     print this text and exit

With no flag it lists what would change and writes nothing. Inside a git repository it reads the files git
knows (tracked, or untracked and not ignored), and --write refuses a file with local changes (changed since staged, or untracked): commit, stash or "git add" it first, so git can undo the codemod.`;

/** A usage error: nothing was read or written. */
const USAGE_ERROR_CODE = 2;

class ClassRenameFlags {
  static readonly WRITE = '--write';
  static readonly ALL = '--all';
  static readonly CHECK = '--check';
  static readonly REVERSE = '--reverse';
  static readonly HELP = '--help';
  static readonly HELP_SHORT = '-h';

  static readonly SCHEME_SET = new Set<string>([
    this.WRITE,
    this.ALL,
    this.CHECK,
    this.REVERSE,
    this.HELP,
    this.HELP_SHORT,
  ]);

  static isValid(value: string): boolean {
    return this.SCHEME_SET.has(value);
  }
}

export interface IClassRename {
  oldName: string;
  newName: string;
  /** The packages that export it; a module specifier is theirs when it is the package or a sub-path of it. */
  packages: ReadonlyArray<string>;
  /** Static members renamed with the class: old name to new. */
  members?: Readonly<Record<string, string>>;
  /** Set on a rename of 0.5.0: `--reverse` takes 0.5.1 back to 0.5.0, so it leaves this name as it is. */
  keptByReverse?: boolean;
}

/** `@venizia/ignis` re-exports the helpers as types only, so a value import of these classes comes from `@venizia/ignis-helpers`. */
const HELPERS = ['@venizia/ignis-helpers', '@venizia/ignis'];

const TESTING = ['@venizia/dev-configs/testing'];

const DEV_CONFIGS = ['@venizia/dev-configs'];

const KERNEL = ['@venizia/ignis-kernel', '@venizia/ignis'];

const INVERSION = ['@venizia/ignis-inversion', ...HELPERS];

const CONNECTORS = ['@venizia/ignis-connectors'];

const IGNIS = ['@venizia/ignis'];

/** `@venizia/ignis` is core-server; its components also sit on sub-paths such as `/mail` and `/static-asset`. */
const CORE_SERVER = ['@venizia/ignis'];

/** The members `Retry` has under new names: both old class names carry them. */
const RETRY_MEMBERS = {
  executeWithRetry: 'run',
  executeWithRetryUntil: 'until',
  computeBackoffDelayMs: 'delayOf',
  isRetryTimeoutError: 'isTimeout',
};

const CREDENTIAL_MEMBERS = { hash: 'create' };

const REJECTION_MEMBERS = { rejectionOf: 'of', expectRejection: 'expect' };

const SPAWN_MEMBERS = { spawnSyncBounded: 'syncBounded' };

/** The members each class lost its `Utility` name with: a member keeps its meaning, only the word changes. */
const ECHO_MEMBERS = { toSafeEcho: 'safe', toSafeText: 'text' };

const MULTIPART_MEMBERS = {
  parseMultipartBody: 'read',
  buildContentDispositionHeader: 'contentDisposition',
};

const MODULAR_MEMBERS = { setProjectRoot: 'setRoot', getProjectRoot: 'root' };

const TIMING_MEMBERS = { executeWithMeasure: 'measure', getSeconds: 'seconds' };

/** The renamed classes: add a row for the next rename. */
export class ClassRenameTable {
  static readonly ROWS: ReadonlyArray<IClassRename> = [
    // The Utility row comes first for the three classes below: `--reverse` takes the first row for a new name, and 0.5.0 exports the Utility name.
    {
      oldName: 'CredentialUtility',
      newName: 'CredentialHash',
      packages: HELPERS,
      members: CREDENTIAL_MEMBERS,
    },
    {
      oldName: 'CredentialHelper',
      newName: 'CredentialHash',
      packages: HELPERS,
      members: CREDENTIAL_MEMBERS,
    },
    // The core-server classes of the `utilities` folders, renamed by role. `@venizia/ignis` re-exports them.
    { oldName: 'MailMimeUtility', newName: 'MailMIME', packages: CORE_SERVER },
    { oldName: 'MailTypeUtility', newName: 'MailGuard', packages: CORE_SERVER },
    {
      oldName: 'DrizzleResultUtility',
      newName: 'DrizzleResult',
      packages: CORE_SERVER,
      members: { readResultRows: 'rows' },
    },
    {
      oldName: 'StaticAssetCommitTokenUtility',
      newName: 'StaticAssetCommitToken',
      packages: CORE_SERVER,
    },
    {
      oldName: 'StaticAssetIngestUtility',
      newName: 'StaticAssetIngest',
      packages: CORE_SERVER,
      members: { fromUrl: 'fromURL' },
    },
    {
      oldName: 'StaticAssetObjectLinkUtility',
      newName: 'StaticAssetObjectLink',
      packages: CORE_SERVER,
    },
    { oldName: 'QueryStringUtility', newName: 'QueryString', packages: HELPERS },
    { oldName: 'RedisUtility', newName: 'RedisConnection', packages: HELPERS },
    // RetryUtility first: `--reverse` takes the first row for `Retry`, and 0.5.0 exports RetryUtility, not RetryHelper.
    { oldName: 'RetryUtility', newName: 'Retry', packages: HELPERS, members: RETRY_MEMBERS },
    { oldName: 'RetryHelper', newName: 'Retry', packages: HELPERS, members: RETRY_MEMBERS },
    {
      oldName: 'RejectionUtility',
      newName: 'Rejection',
      packages: TESTING,
      members: REJECTION_MEMBERS,
    },
    {
      oldName: 'RejectionHelper',
      newName: 'Rejection',
      packages: TESTING,
      members: REJECTION_MEMBERS,
    },
    { oldName: 'SpawnUtility', newName: 'Spawn', packages: TESTING, members: SPAWN_MEMBERS },
    { oldName: 'SpawnHelper', newName: 'Spawn', packages: TESTING, members: SPAWN_MEMBERS },
    // The classes of static functions that had a plural name: a plural is for a constants list only. The Oxlint trio is the one a consumer lint config imports.
    // The 0.5.0 names first (`--reverse` takes the first row), then the names of the 0.5.1 prereleases; `bun lint` made the lint classes `*LintConfig`.
    { oldName: 'OxlintConfigs', newName: 'BaseLintConfig', packages: DEV_CONFIGS },
    { oldName: 'BrowserOxlintConfigs', newName: 'BrowserLintConfig', packages: DEV_CONFIGS },
    { oldName: 'ReactOxlintConfigs', newName: 'ReactLintConfig', packages: DEV_CONFIGS },
    { oldName: 'BaseOxlintConfig', newName: 'BaseLintConfig', packages: DEV_CONFIGS },
    { oldName: 'BrowserOxlintConfig', newName: 'BrowserLintConfig', packages: DEV_CONFIGS },
    { oldName: 'ReactOxlintConfig', newName: 'ReactLintConfig', packages: DEV_CONFIGS },
    { oldName: 'BindingKeys', newName: 'BindingKey', packages: [...INVERSION, ...KERNEL] },
    { oldName: 'ArtifactBindingKeys', newName: 'ArtifactBindingKey', packages: KERNEL },
    {
      oldName: 'FilterKeys',
      newName: 'FilterKey',
      packages: ['@venizia/ignis-filter', ...KERNEL],
      members: { isJsonPath: 'isJSONPath', parseJsonPath: 'parseJSONPath' },
    },
    { oldName: 'OpenApiSchemas', newName: 'OpenAPISchema', packages: KERNEL },
    {
      oldName: 'OpenApiResponses',
      newName: 'OpenAPIResponse',
      packages: KERNEL,
      members: { htmlResponse: 'html', jsonResponse: 'json', errorResponses: 'errors' },
    },
    { oldName: 'ResponseExtras', newName: 'ResponseExtra', packages: KERNEL },
    { oldName: 'HttpBodies', newName: 'HTTPBody', packages: HELPERS },
    {
      oldName: 'HttpHeaders',
      newName: 'HTTPHeader',
      packages: HELPERS,
      members: { withJsonDefault: 'withJSONDefault' },
    },
    { oldName: 'UrlSafetyRefusals', newName: 'URLSafetyRefusal', packages: HELPERS },
    {
      oldName: 'PlatformaticKafkaPlugins',
      newName: 'PlatformaticKafkaPlugin',
      packages: HELPERS,
      members: { buildRequirePlugin: 'buildRequire', buildWasmPlugin: 'buildWASM' },
    },
    // HTTP is uppercase in an identifier: the names that start with Http.
    { oldName: 'HttpRedirects', newName: 'HTTPRedirect', packages: HELPERS },
    {
      oldName: 'HttpResponseReader',
      newName: 'HTTPResponseReader',
      packages: HELPERS,
      members: { readJson: 'readJSON' },
    },
    { oldName: 'HttpRetry', newName: 'HTTPRetry', packages: HELPERS },
    { oldName: 'HttpStatus', newName: 'HTTPStatus', packages: HELPERS },
    { oldName: 'IHttpRetryOptions', newName: 'IHTTPRetryOptions', packages: HELPERS },
    { oldName: 'THttpHeaders', newName: 'THTTPHeaders', packages: HELPERS },
    { oldName: 'THttpMethod', newName: 'THTTPMethod', packages: HELPERS },
    { oldName: 'THttpProtocol', newName: 'THTTPProtocol', packages: HELPERS },
    { oldName: 'THttpResultCode', newName: 'THTTPResultCode', packages: HELPERS },
    { oldName: 'HttpExtraRequest', newName: 'HTTPExtraRequest', packages: KERNEL },
    { oldName: 'PreferHttpMethodRule', newName: 'PreferHTTPMethodRule', packages: DEV_CONFIGS },
    { oldName: 'HttpDataSource', newName: 'HTTPDataSource', packages: CONNECTORS },
    { oldName: 'HttpReadShapes', newName: 'HTTPReadShapes', packages: CONNECTORS },
    { oldName: 'HttpRepository', newName: 'HTTPRepository', packages: CONNECTORS },
    { oldName: 'IHttpCallOptions', newName: 'IHTTPCallOptions', packages: CONNECTORS },
    {
      oldName: 'IHttpDataSourceSettings',
      newName: 'IHTTPDataSourceSettings',
      packages: CONNECTORS,
    },
    { oldName: 'IHttpReadResult', newName: 'IHTTPReadResult', packages: CONNECTORS },
    { oldName: 'IHttpRequestContext', newName: 'IHTTPRequestContext', packages: CONNECTORS },
    { oldName: 'IHttpSearchResult', newName: 'IHTTPSearchResult', packages: CONNECTORS },
    { oldName: 'IHttpUnauthorizedInfo', newName: 'IHTTPUnauthorizedInfo', packages: CONNECTORS },
    { oldName: 'IHttpWriteResult', newName: 'IHTTPWriteResult', packages: CONNECTORS },
    { oldName: 'THttpBody', newName: 'THTTPBody', packages: CONNECTORS },
    { oldName: 'THttpExtraQuery', newName: 'THTTPExtraQuery', packages: CONNECTORS },
    { oldName: 'THttpFetch', newName: 'THTTPFetch', packages: CONNECTORS },
    { oldName: 'THttpReadShape', newName: 'THTTPReadShape', packages: CONNECTORS },
    { oldName: 'THttpRepositoryPaths', newName: 'THTTPRepositoryPaths', packages: CONNECTORS },
    // An acronym is uppercase in a name: the classes and types of 0.5.0 that had Json, Url, Grpc, Sql, Api and the like in a word.
    {
      oldName: 'ICrudRepository',
      newName: 'ICRUDRepository',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TAuthenticationRestOptions',
      newName: 'TAuthenticationRESTOptions',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'IRestComponentConfig',
      newName: 'IRESTComponentConfig',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'RestBindingKeys',
      newName: 'RESTBindingKeys',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'RestComponent',
      newName: 'RESTComponent',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'AbstractRestController',
      newName: 'AbstractRESTController',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'BaseRestController',
      newName: 'BaseRESTController',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'CrudControllerFactory',
      newName: 'CRUDControllerFactory',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'ReadableCrudController',
      newName: 'ReadableCRUDController',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'PersistableCrudController',
      newName: 'PersistableCRUDController',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'AbstractCrudController',
      newName: 'AbstractCRUDController',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'RestPaths',
      newName: 'RESTPaths',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'CrudRoutes',
      newName: 'CRUDRoutes',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TCrudRepositoryClass',
      newName: 'TCRUDRepositoryClass',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'ICrudControllerOptions',
      newName: 'ICRUDControllerOptions',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TCrudRoutes',
      newName: 'TCRUDRoutes',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TJsonResponse',
      newName: 'TJSONResponse',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'RestApplication',
      newName: 'RESTApplication',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'IRestApplication',
      newName: 'IRESTApplication',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'RestControllerRegistry',
      newName: 'RESTControllerRegistry',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'GrpcControllerRegistry',
      newName: 'GRPCControllerRegistry',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'IRestControllerMetadata',
      newName: 'IRESTControllerMetadata',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'IGrpcControllerMetadata',
      newName: 'IGRPCControllerMetadata',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'IRpcMetadata',
      newName: 'IRPCMetadata',
      packages: ['@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TBrowserApiMatch',
      newName: 'TBrowserAPIMatch',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'IBrowserApiPattern',
      newName: 'IBrowserAPIPattern',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'BrowserApiPatterns',
      newName: 'BrowserAPIPatterns',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'NoTypedRequestJsonRule',
      newName: 'NoTypedRequestJSONRule',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'TFrameworkApiMatch',
      newName: 'TFrameworkAPIMatch',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'IFrameworkApiPattern',
      newName: 'IFrameworkAPIPattern',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'FrameworkApiPatterns',
      newName: 'FrameworkAPIPatterns',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'PreferFrameworkApiRule',
      newName: 'PreferFrameworkAPIRule',
      packages: ['@venizia/dev-configs'],
    },
    {
      oldName: 'JWKSUrlPolicy',
      newName: 'JWKSURLPolicy',
      packages: ['@venizia/ignis'],
      members: { assertUrl: 'assertURL' },
    },
    {
      oldName: 'IUrlSafetyPolicy',
      newName: 'IURLSafetyPolicy',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IStaticAssetIngestFromUrlResult',
      newName: 'IStaticAssetIngestFromURLResult',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'IStaticAssetIngestFromUrlOptions',
      newName: 'IStaticAssetIngestFromURLOptions',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'IApiReferenceOptions',
      newName: 'IAPIReferenceOptions',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'ApiReferenceComponent',
      newName: 'APIReferenceComponent',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'TApiReferenceSecurityScheme',
      newName: 'TAPIReferenceSecurityScheme',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'ApiReferenceBindingKeys',
      newName: 'APIReferenceBindingKeys',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'HealthCheckRestPaths',
      newName: 'HealthCheckRESTPaths',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'GrpcComponent', newName: 'GRPCComponent', packages: ['@venizia/ignis'] },
    {
      oldName: 'IGrpcComponentConfig',
      newName: 'IGRPCComponentConfig',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'GrpcBindingKeys', newName: 'GRPCBindingKeys', packages: ['@venizia/ignis'] },
    {
      oldName: 'IAmazonSesMailOptions',
      newName: 'IAmazonSESMailOptions',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'TAmazonSesConfig', newName: 'TAmazonSESConfig', packages: ['@venizia/ignis'] },
    { oldName: 'IAmazonSesClient', newName: 'IAmazonSESClient', packages: ['@venizia/ignis'] },
    {
      oldName: 'IAmazonSesSendEmailInput',
      newName: 'IAmazonSESSendEmailInput',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'TAmazonSesModule', newName: 'TAmazonSESModule', packages: ['@venizia/ignis'] },
    { oldName: 'TAmazonSesClient', newName: 'TAmazonSESClient', packages: ['@venizia/ignis'] },
    {
      oldName: 'AmazonSesTransportHelper',
      newName: 'AmazonSESTransportHelper',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'ServerInfoRestPaths',
      newName: 'ServerInfoRESTPaths',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'TGrpcResultCode',
      newName: 'TGRPCResultCode',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'AbstractGrpcController',
      newName: 'AbstractGRPCController',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'GrpcRequestAdapter', newName: 'GRPCRequestAdapter', packages: ['@venizia/ignis'] },
    { oldName: 'BaseGrpcController', newName: 'BaseGRPCController', packages: ['@venizia/ignis'] },
    { oldName: 'GrpcTimeoutGuard', newName: 'GRPCTimeoutGuard', packages: ['@venizia/ignis'] },
    {
      oldName: 'IGrpcListenerOptions',
      newName: 'IGRPCListenerOptions',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'GrpcListenerHelper', newName: 'GRPCListenerHelper', packages: ['@venizia/ignis'] },
    {
      oldName: 'GrpcNativeCallStore',
      newName: 'GRPCNativeCallStore',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'GrpcNativeWriter', newName: 'GRPCNativeWriter', packages: ['@venizia/ignis'] },
    { oldName: 'TGrpcNativeTls', newName: 'TGRPCNativeTLS', packages: ['@venizia/ignis'] },
    { oldName: 'IGrpcNativeOptions', newName: 'IGRPCNativeOptions', packages: ['@venizia/ignis'] },
    { oldName: 'IGrpcNativeCall', newName: 'IGRPCNativeCall', packages: ['@venizia/ignis'] },
    { oldName: 'IGrpcNativeAnswer', newName: 'IGRPCNativeAnswer', packages: ['@venizia/ignis'] },
    { oldName: 'IConnectRpcModule', newName: 'IConnectRPCModule', packages: ['@venizia/ignis'] },
    {
      oldName: 'IGrpcNativeAdapterOptions',
      newName: 'IGRPCNativeAdapterOptions',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'IGrpcLimits', newName: 'IGRPCLimits', packages: ['@venizia/ignis'] },
    {
      oldName: 'IGrpcControllerOptions',
      newName: 'IGRPCControllerOptions',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'TRpcHandler', newName: 'TRPCHandler', packages: ['@venizia/ignis'] },
    { oldName: 'TRpcMiddleware', newName: 'TRPCMiddleware', packages: ['@venizia/ignis'] },
    { oldName: 'IRpcRegistration', newName: 'IRPCRegistration', packages: ['@venizia/ignis'] },
    {
      oldName: 'IGrpcDefineRouteOptions',
      newName: 'IGRPCDefineRouteOptions',
      packages: ['@venizia/ignis'],
    },
    {
      oldName: 'IGrpcBindRouteOptions',
      newName: 'IGRPCBindRouteOptions',
      packages: ['@venizia/ignis'],
    },
    { oldName: 'IGrpcController', newName: 'IGRPCController', packages: ['@venizia/ignis'] },
    {
      oldName: 'TGrpcMethod',
      newName: 'TGRPCMethod',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IMeilisearchIndexApi',
      newName: 'IMeilisearchIndexAPI',
      packages: ['@venizia/ignis-connectors'],
    },
    {
      oldName: 'RecursiveTreeSql',
      newName: 'RecursiveTreeSQL',
      packages: ['@venizia/ignis-connectors', '@venizia/ignis'],
    },
    {
      oldName: 'TLibSqlDriverOptions',
      newName: 'TLibSQLDriverOptions',
      packages: ['@venizia/ignis-connectors'],
    },
    { oldName: 'LibSqlDriver', newName: 'LibSQLDriver', packages: ['@venizia/ignis-connectors'] },
    { oldName: 'SupabaseRls', newName: 'SupabaseRLS', packages: ['@venizia/ignis-connectors'] },
    {
      oldName: 'TSqlFragment',
      newName: 'TSQLFragment',
      packages: ['@venizia/ignis-filter', '@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TJsonColumnKey',
      newName: 'TJSONColumnKey',
      packages: ['@venizia/ignis-filter', '@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'TJsonPathKey',
      newName: 'TJSONPathKey',
      packages: ['@venizia/ignis-filter', '@venizia/ignis-kernel', '@venizia/ignis'],
    },
    {
      oldName: 'WorkerBffTransport',
      newName: 'WorkerBFFTransport',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'InProcessBffTransport',
      newName: 'InProcessBFFTransport',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'IInstallBffFetchOptions',
      newName: 'IInstallBFFFetchOptions',
      packages: ['@venizia/ignis-worker'],
    },
    { oldName: 'BffFetchBridge', newName: 'BFFFetchBridge', packages: ['@venizia/ignis-worker'] },
    { oldName: 'IBffTransport', newName: 'IBFFTransport', packages: ['@venizia/ignis-worker'] },
    {
      oldName: 'SharedBffTransport',
      newName: 'SharedBFFTransport',
      packages: ['@venizia/ignis-worker'],
    },
    { oldName: 'BffRoles', newName: 'BFFRoles', packages: ['@venizia/ignis-worker'] },
    { oldName: 'TBffRole', newName: 'TBFFRole', packages: ['@venizia/ignis-worker'] },
    {
      oldName: 'ISharedBffTransportOptions',
      newName: 'ISharedBFFTransportOptions',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'BffEnvelope',
      newName: 'BFFEnvelope',
      packages: ['@venizia/ignis-worker'],
      members: { toSyntheticUrl: 'toSyntheticURL' },
    },
    {
      oldName: 'IBffRequestEnvelope',
      newName: 'IBFFRequestEnvelope',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'IBffResponseEnvelope',
      newName: 'IBFFResponseEnvelope',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'IBffErrorEnvelope',
      newName: 'IBFFErrorEnvelope',
      packages: ['@venizia/ignis-worker'],
    },
    {
      oldName: 'TokenUidHelper',
      newName: 'TokenUIDHelper',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'NumericUidHelper',
      newName: 'NumericUIDHelper',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'SnowflakeUidHelper',
      newName: 'SnowflakeUIDHelper',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'OpaqueUidHelper',
      newName: 'OpaqueUIDHelper',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UuidV4Generator',
      newName: 'UUIDV4Generator',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UuidV7Generator',
      newName: 'UUIDV7Generator',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UuidV5Generator',
      newName: 'UUIDV5Generator',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UuidHelper',
      newName: 'UUIDHelper',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IUuidInspection',
      newName: 'IUUIDInspection',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UuidNamespaces',
      newName: 'UUIDNamespaces',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IUidSegment',
      newName: 'IUIDSegment',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IOpaqueUidOptions',
      newName: 'IOpaqueUIDOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'INextOpaqueUidOptions',
      newName: 'INextOpaqueUIDOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'ITokenUidOptions',
      newName: 'ITokenUIDOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'INextTokenUidOptions',
      newName: 'INextTokenUIDOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'INumericUidOptions',
      newName: 'INumericUIDOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UidAlphabets',
      newName: 'UIDAlphabets',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UidCaseForms',
      newName: 'UIDCaseForms',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TUidCaseForm',
      newName: 'TUIDCaseForm',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UidTokenEncodings',
      newName: 'UIDTokenEncodings',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TUidTokenEncoding',
      newName: 'TUIDTokenEncoding',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IRedisJson',
      newName: 'IRedisJSON',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'INetworkTcpClientProps',
      newName: 'INetworkTCPClientProps',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'BaseNetworkTcpClient',
      newName: 'BaseNetworkTCPClient',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'NetworkTlsTcpClient',
      newName: 'NetworkTLSTCPClient',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'NetworkTcpClient',
      newName: 'NetworkTCPClient',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'ITcpSocketServerOptions',
      newName: 'ITCPSocketServerOptions',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'NetworkTcpServer',
      newName: 'NetworkTCPServer',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'NetworkTlsTcpServer',
      newName: 'NetworkTLSTCPServer',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TcpClientStates',
      newName: 'TCPClientStates',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TTcpClientState',
      newName: 'TTCPClientState',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'ITcpSocketClient',
      newName: 'ITCPSocketClient',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'BaseNetworkTcpServer',
      newName: 'BaseNetworkTCPServer',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UrlBuilder',
      newName: 'URLBuilder',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UrlPolicy',
      newName: 'URLPolicy',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
      members: { assertSafeUrl: 'assertSafeURL' },
    },
    {
      oldName: 'UrlGuard',
      newName: 'URLGuard',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
      members: { assertReachableUrl: 'assertReachableURL' },
    },
    {
      oldName: 'UrlFetchError',
      newName: 'URLFetchError',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'IUrlTrustedHosts',
      newName: 'IURLTrustedHosts',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UrlSchemes',
      newName: 'URLSchemes',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'UrlSafetyDefaults',
      newName: 'URLSafetyDefaults',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'PlatformaticWasmSpecifiers',
      newName: 'PlatformaticWASMSpecifiers',
      packages: ['@venizia/ignis-helpers'],
    },
    {
      oldName: 'TJsonPrimitive',
      newName: 'TJSONPrimitive',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TJsonValue',
      newName: 'TJSONValue',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'MimeTypes',
      newName: 'MIMETypes',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    {
      oldName: 'TMimeTypes',
      newName: 'TMIMETypes',
      packages: ['@venizia/ignis-helpers', '@venizia/ignis'],
    },
    { oldName: 'UrlSafetyErrors', newName: 'URLSafetyErrors', packages: HELPERS },
    { oldName: 'CommitOutcomes', newName: 'CommitOutcome', packages: CONNECTORS },
    { oldName: 'UniqueKeys', newName: 'UniqueKey', packages: CONNECTORS },
    {
      oldName: 'RelationDeclarations',
      newName: 'RelationDeclaration',
      packages: [...CONNECTORS, ...IGNIS],
      members: { toRelationConfigs: 'toConfigs' },
    },
    { oldName: 'AuthModelColumns', newName: 'AuthModelColumn', packages: IGNIS },
    {
      oldName: 'trackableHeaders',
      newName: 'TrackableHeadersSchema',
      packages: KERNEL,
      keptByReverse: true,
    },
    {
      oldName: 'countableHeaders',
      newName: 'CountableHeadersSchema',
      packages: KERNEL,
      keptByReverse: true,
    },
    {
      oldName: 'defaultRequestHeaders',
      newName: 'DefaultRequestHeadersSchema',
      packages: KERNEL,
      keptByReverse: true,
    },
    { oldName: 'TErrorResponse', newName: 'TErrorOutput', packages: KERNEL, keptByReverse: true },
    {
      oldName: 'vaultAuthSchema',
      newName: 'VaultAuthSchema',
      packages: ['@venizia/ignis-helpers'],
    },
    // TSecretsRegistration first: `--reverse` takes the first row for `TSecretRegistration`, and 0.5.0 exports TSecretsRegistration.
    { oldName: 'TSecretsRegistration', newName: 'TSecretRegistration', packages: HELPERS },
    { oldName: 'ISecretsRegistration', newName: 'TSecretRegistration', packages: HELPERS },
    { oldName: 'AbortSignals', newName: 'Cancellation', packages: HELPERS },
    { oldName: 'EchoUtility', newName: 'Echo', packages: HELPERS, members: ECHO_MEMBERS },
    {
      oldName: 'FormBodyUtility',
      newName: 'RequestReader',
      packages: HELPERS,
      members: { readFormBody: 'readForm' },
    },
    {
      oldName: 'RequestUtility',
      newName: 'Multipart',
      packages: HELPERS,
      members: MULTIPART_MEMBERS,
    },
    { oldName: 'ModuleUtility', newName: 'Modular', packages: HELPERS, members: MODULAR_MEMBERS },
    {
      oldName: 'PerformanceUtility',
      newName: 'Timing',
      packages: HELPERS,
      members: TIMING_MEMBERS,
    },
    { oldName: 'SecretsHelperFactory', newName: 'SecretHelperFactory', packages: HELPERS },
    { oldName: 'AbstractSecretsHelper', newName: 'AbstractSecretHelper', packages: HELPERS },
    { oldName: 'ISecretsHelper', newName: 'ISecretHelper', packages: HELPERS },
    { oldName: 'ISecretsHelperOptions', newName: 'ISecretHelperOptions', packages: HELPERS },
    {
      oldName: 'IDotenvSecretsRegistration',
      newName: 'IDotenvSecretRegistration',
      packages: HELPERS,
    },
    {
      oldName: 'IHashiCorpSecretsRegistration',
      newName: 'IHashiCorpSecretRegistration',
      packages: HELPERS,
    },
    {
      oldName: 'ISystemEnvsSecretsRegistration',
      newName: 'ISystemEnvSecretRegistration',
      packages: HELPERS,
    },
    { oldName: 'SystemEnvsHelper', newName: 'SystemEnvHelper', packages: HELPERS },
    {
      oldName: 'IWebSocketServerOptions',
      newName: 'TWebSocketServerOptions',
      packages: HELPERS,
      keptByReverse: true,
    },
    { oldName: 'ObjectUtility', newName: 'Value', packages: INVERSION },
    {
      oldName: 'ResolverUtility',
      newName: 'Resolver',
      packages: ['@venizia/ignis-kernel', ...INVERSION],
    },
    {
      oldName: 'DataRangeUtility',
      newName: 'DataRange',
      packages: KERNEL,
      members: { buildDataRange: 'build' },
    },
    {
      oldName: 'ContextUtility',
      newName: 'TypedContext',
      packages: KERNEL,
      members: { asTypedContext: 'as' },
    },
    {
      oldName: 'ModelUtility',
      newName: 'EntityId',
      packages: KERNEL,
      members: { toEntityId: 'from' },
    },
    { oldName: 'InjectableUtility', newName: 'InjectableConfig', packages: KERNEL },
    {
      oldName: 'RedactUtility',
      newName: 'Redact',
      packages: HELPERS,
      members: {
        redactSecrets: 'secrets',
        redactUrlCredentials: 'urlCredentials',
        toJsonSafe: 'toJSONSafe',
      },
    },
    { oldName: 'HookUtility', newName: 'QueueHook', packages: HELPERS },
    { oldName: 'LoggerConfigUtility', newName: 'LoggerConfig', packages: HELPERS },
    {
      oldName: 'LogFormatUtility',
      newName: 'LogFormat',
      packages: HELPERS,
      members: { formatMessage: 'message' },
    },
    { oldName: 'StorageUtility', newName: 'StorageResult', packages: HELPERS },
    {
      oldName: 'JsonPathUtility',
      newName: 'JSONPath',
      packages: CONNECTORS,
      members: {
        isJsonPath: 'is',
        parseJsonPath: 'parse',
        validateJsonPathComponents: 'validateComponents',
        validateJsonColumnType: 'validateColumnType',
      },
    },
    { oldName: 'RelationalEntityUtility', newName: 'RelationalEntity', packages: CONNECTORS },
    {
      oldName: 'ScopeFilterUtility',
      newName: 'ScopeFilter',
      packages: CONNECTORS,
      members: { assertScopeFilterSupported: 'assertSupported' },
    },
    {
      oldName: 'SearchQueryParamsUtility',
      newName: 'SearchQuery',
      packages: CONNECTORS,
      members: { toSearchQueryParams: 'from' },
    },
    { oldName: 'SearchSettingsUtility', newName: 'SearchConfig', packages: CONNECTORS },
    {
      oldName: 'SearchControllerOptionsUtility',
      newName: 'SearchControllerConfig',
      packages: CONNECTORS,
    },
    {
      oldName: 'SearchResponseUtility',
      newName: 'SearchResponse',
      packages: CONNECTORS,
      members: { isResponse: 'is' },
    },
    {
      oldName: 'GrpcStatusUtility',
      newName: 'GRPCStatus',
      packages: IGNIS,
      members: { fromHttp: 'fromHTTP' },
    },
    { oldName: 'GrpcHeaderUtility', newName: 'GRPCHeader', packages: IGNIS },
    {
      oldName: 'IRelationalDataSourceOpening',
      newName: 'TRelationalDataSourceOpening',
      packages: ['@venizia/ignis-connectors'],
    },
  ];
}

export interface IClassRenamesResult {
  output: string;
  changed: boolean;
  /** How many identifiers were renamed. */
  rewritten: number;
  /** The imports left for a person: their name is declared again further down the file. */
  manual: ICodemodRewrite['manual'];
}

/** What a codemod did to one file. */
export interface ICodemodRewrite {
  output: string;
  changed: boolean;
  rewritten: number;
  /** The lines the codemod leaves to a person. */
  manual: Array<{ line: number; note: string }>;
  /** Lines worth a review that are no work of the codemod: `--check` does not fail on them. */
  info?: Array<{ line: number; note: string }>;
}

/** A codemod that runs through the command of this file: which files it reads, and what it does to one. */
export interface IFileCodemod {
  name: string;
  usage: string;
  isReversible: boolean;
  /** Whether the codemod removes the names it counts, so the summary does not say it renamed them. */
  isRemoval?: boolean;
  /** What the summary counts, and what a write did to it; renamed names by default. */
  unit?: { noun: string; verb: string };
  /** A file holding none of these is not read. */
  marks: (opts: { reverse: boolean }) => ReadonlyArray<string>;
  rewrite: (input: {
    typescript: typeof import('typescript');
    fileName: string;
    source: string;
    reverse: boolean;
  }) => ICodemodRewrite;
}

/** The prefix of the alias a renamed import gets when the file already declares the new name. */
export const ALIAS_PREFIX = 'Ignis';

/** Renames the classes of `ClassRenameTable` where a file imports them. */
export class ClassRename {
  private static reversed(opts: { row: IClassRename }): IClassRename {
    const { row } = opts;
    const members = Object.fromEntries(
      Object.entries(row.members ?? {}).map(([from, to]) => {
        return [to, from];
      }),
    );

    return { ...row, oldName: row.newName, newName: row.oldName, members };
  }

  /** The renamed class of `ns.Class`, for the members read through a namespace import. */
  private static namespaceOwner(opts: {
    typescript: typeof import('typescript');
    node: import('typescript').Node;
    namespaces: Map<string, ReadonlyArray<IClassRename>>;
  }): IClassRename | undefined {
    const { typescript: ts, node, namespaces } = opts;
    let scope: import('typescript').Node;
    let member: string;

    if (ts.isPropertyAccessExpression(node)) {
      [scope, member] = [node.expression, node.name.text];
    } else if (ts.isQualifiedName(node)) {
      [scope, member] = [node.left, node.right.text];
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      [scope, member] = [node.expression, node.argumentExpression.text];
    } else {
      return undefined;
    }

    return ts.isIdentifier(scope)
      ? namespaces.get(scope.text)?.find((row) => {
          return row.oldName === member;
        })
      : undefined;
  }

  /** The first declaration of `name` in the file, an import included; `except` is a name that does not count. */
  private static findDeclaration(opts: {
    typescript: typeof import('typescript');
    file: import('typescript').SourceFile;
    name: string;
    except?: import('typescript').Node;
    /** Only the declarations that name a type: a type alias, an interface, a type parameter, a class, an enum. */
    isTypeOnly?: boolean;
  }): import('typescript').Node | undefined {
    const { typescript: ts, file, name, except, isTypeOnly = false } = opts;
    let declaration: import('typescript').Node | undefined;

    const walk = (node: import('typescript').Node): void => {
      const isTypeDeclaration =
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isTypeParameterDeclaration(node) ||
        ts.isEnumDeclaration(node);
      const isValueDeclaration =
        ts.isVariableDeclaration(node) ||
        ts.isBindingElement(node) ||
        ts.isParameter(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isImportClause(node) ||
        ts.isImportSpecifier(node) ||
        ts.isNamespaceImport(node) ||
        ts.isImportEqualsDeclaration(node);
      const isDeclaration = isTypeDeclaration || (!isTypeOnly && isValueDeclaration);

      if (
        isDeclaration &&
        node.name &&
        node.name !== except &&
        ts.isIdentifier(node.name) &&
        node.name.text === name
      ) {
        declaration ??= node;
      }

      ts.forEachChild(node, walk);
    };

    walk(file);

    return declaration;
  }

  /** Whether an import of one of the row's packages already brings in the new name, under that name. */
  private static importsNewName(opts: {
    typescript: typeof import('typescript');
    file: import('typescript').SourceFile;
    row: IClassRename;
  }): boolean {
    const { typescript: ts, file, row } = opts;

    return file.statements.some((statement) => {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier) ||
        !ClassRename.owns({ row, specifier: statement.moduleSpecifier.text })
      ) {
        return false;
      }

      const bindings = statement.importClause?.namedBindings;

      return (
        bindings !== undefined &&
        ts.isNamedImports(bindings) &&
        bindings.elements.some((element) => {
          return !element.propertyName && element.name.text === row.newName;
        })
      );
    });
  }

  private static owns(opts: { row: IClassRename; specifier: string }): boolean {
    const { row, specifier } = opts;

    return row.packages.some((name) => {
      return specifier === name || specifier.startsWith(`${name}/`);
    });
  }

  /** The edit that drops one name from the braces of an import; a left-empty import goes whole. */
  private static planRemoval(opts: {
    file: import('typescript').SourceFile;
    declaration: import('typescript').ImportDeclaration;
    elements: ReadonlyArray<import('typescript').ImportSpecifier>;
    element: import('typescript').ImportSpecifier;
    removed: ReadonlySet<import('typescript').ImportSpecifier>;
  }): { start: number; end: number; text: string } {
    const { file, declaration, elements, element, removed } = opts;
    const index = elements.indexOf(element);
    const next = elements[index + 1];

    if (
      elements.slice(index + 1).some((candidate) => {
        return !removed.has(candidate);
      }) &&
      next
    ) {
      return { start: element.getStart(file), end: next.getStart(file), text: '' };
    }

    const kept = elements.slice(0, index).filter((candidate) => {
      return !removed.has(candidate);
    });
    const previous = kept[kept.length - 1];

    if (previous) {
      return { start: previous.end, end: element.end, text: '' };
    }

    const newline = /^\r?\n/.exec(file.text.slice(declaration.end))?.[0] ?? '';

    return { start: declaration.getStart(file), end: declaration.end + newline.length, text: '' };
  }

  static rewrite(opts: {
    typescript: typeof import('typescript');
    fileName: string;
    source: string;
    /** Rename the new names back to the old ones. */
    reverse?: boolean;
    /** The renames to apply; the class rename table by default. */
    rows?: ReadonlyArray<IClassRename>;
  }): IClassRenamesResult {
    const { typescript: ts, fileName, source, reverse = false } = opts;
    const rows = (opts.rows ?? ClassRenameTable.ROWS)
      .filter((row) => {
        return !(reverse && row.keptByReverse);
      })
      .map((row) => {
        return reverse ? ClassRename.reversed({ row }) : row;
      });
    const scriptKind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKind);
    const edits = new Map<number, { start: number; end: number; text: string }>();

    const rowsOf = (specifier: string): ReadonlyArray<IClassRename> => {
      return rows.filter((row) => {
        return ClassRename.owns({ row, specifier });
      });
    };

    const manual: ICodemodRewrite['manual'] = [];

    const rename = (node: import('typescript').Node, row: IClassRename, text = row.newName) => {
      const start = node.getStart(file);
      edits.set(start, { start, end: node.getEnd(), text });
    };

    /** The local names to rename everywhere in the file, and the namespace imports whose members are renamed. */
    const locals = new Map<string, IClassRename>();
    const namespaces = new Map<string, ReadonlyArray<IClassRename>>();
    /** Every local name of a renamed class, aliases included: its members are renamed through it. */
    const owners = new Map<string, IClassRename>();

    const renameImport = (args: {
      statement: import('typescript').ImportDeclaration;
      owned: ReadonlyArray<IClassRename>;
    }): void => {
      const { statement, owned } = args;

      const bindings = statement.importClause?.namedBindings;

      if (bindings && ts.isNamespaceImport(bindings)) {
        namespaces.set(bindings.name.text, owned);

        return;
      }

      if (!bindings || !ts.isNamedImports(bindings)) {
        return;
      }

      /** The specifiers dropped because the new name is imported already. */
      const removed = new Set<import('typescript').ImportSpecifier>();

      for (const element of bindings.elements) {
        const imported = element.propertyName ?? element.name;
        const row = owned.find((entry) => {
          return entry.oldName === imported.text;
        });

        if (!row) {
          continue;
        }

        owners.set(element.name.text, row);

        if (element.propertyName) {
          rename(imported, row);
          continue;
        }

        const shadow = ClassRename.findDeclaration({
          typescript: ts,
          file,
          name: row.oldName,
          except: element.name,
          isTypeOnly: true,
        });

        if (shadow) {
          const { line } = file.getLineAndCharacterOfPosition(shadow.getStart(file));
          manual.push({
            line: line + 1,
            note: `\`${row.oldName}\` is declared again here, so its uses cannot be told apart from the import: rename the import and its uses to ${row.newName} by hand`,
          });
          continue;
        }

        if (ClassRename.importsNewName({ typescript: ts, file, row })) {
          removed.add(element);
          locals.set(element.name.text, row);
          continue;
        }

        const isTaken =
          ClassRename.findDeclaration({ typescript: ts, file, name: row.newName }) !== undefined;
        const local = isTaken ? `${ALIAS_PREFIX}${row.newName}` : row.newName;
        rename(imported, row, isTaken ? `${row.newName} as ${local}` : row.newName);
        locals.set(element.name.text, { ...row, newName: local });
      }

      for (const element of removed) {
        const edit = ClassRename.planRemoval({
          file,
          declaration: statement,
          elements: bindings.elements,
          element,
          removed,
        });
        edits.set(edit.start, edit);
      }
    };

    const renameExport = (args: {
      clause: import('typescript').NamedExports;
      owned: ReadonlyArray<IClassRename>;
    }): void => {
      const { clause, owned } = args;

      for (const element of clause.elements) {
        const exported = element.propertyName ?? element.name;
        const row = owned.find((entry) => {
          return entry.oldName === exported.text;
        });

        if (row) {
          rename(exported, row);
        }
      }
    };

    for (const statement of file.statements) {
      if (
        (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
        statement.moduleSpecifier &&
        ts.isStringLiteralLike(statement.moduleSpecifier)
      ) {
        const owned = rowsOf(statement.moduleSpecifier.text);

        if (owned.length === 0) {
          continue;
        }

        if (ts.isImportDeclaration(statement)) {
          renameImport({ statement, owned });
        } else if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
          renameExport({ clause: statement.exportClause, owned });
        }
      }
    }

    if (locals.size === 0 && namespaces.size === 0 && edits.size === 0) {
      return { output: source, changed: false, rewritten: 0, manual };
    }

    /** An identifier that names a property, member or attribute, not the class. */
    const isMemberName = (node: import('typescript').Identifier): boolean => {
      const parent = node.parent;

      if (ts.isPropertyAccessExpression(parent)) {
        return parent.name === node;
      }

      if (ts.isQualifiedName(parent)) {
        return parent.right === node;
      }

      if (ts.isBindingElement(parent)) {
        return parent.propertyName === node;
      }

      return (
        (ts.isPropertyAssignment(parent) ||
          ts.isPropertyDeclaration(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent) ||
          ts.isMethodSignature(parent) ||
          ts.isGetAccessorDeclaration(parent) ||
          ts.isSetAccessorDeclaration(parent) ||
          ts.isEnumMember(parent) ||
          ts.isJsxAttribute(parent)) &&
        parent.name === node
      );
    };

    const visit = (node: import('typescript').Node): void => {
      if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
        return;
      }

      if (ts.isIdentifier(node)) {
        const row = locals.get(node.text);

        if (row && !isMemberName(node)) {
          // `{ Old }` in an object literal or a destructuring keeps its key: `{ Old: New }`.
          const isShorthand =
            (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) ||
            (ts.isBindingElement(node.parent) &&
              !node.parent.propertyName &&
              node.parent.name === node);

          rename(node, row, isShorthand ? `${node.text}: ${row.newName}` : row.newName);
        }
      }

      if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
        const { expression, argumentExpression } = node;
        const name = argumentExpression.text;
        const owned = ts.isIdentifier(expression) ? namespaces.get(expression.text) : undefined;
        const holder = ts.isIdentifier(expression)
          ? owners.get(expression.text)
          : ClassRename.namespaceOwner({ typescript: ts, node: expression, namespaces });
        const row =
          owned?.find((entry) => {
            return entry.oldName === name;
          }) ?? holder;
        const renamed = owned ? row?.newName : holder?.members?.[name];

        if (row && renamed) {
          const quote = argumentExpression.getText(file).charAt(0);
          rename(argumentExpression, row, `${quote}${renamed}${quote}`);
        }
      }

      if (ts.isPropertyAccessExpression(node) || ts.isQualifiedName(node)) {
        const [scope, member] = ts.isPropertyAccessExpression(node)
          ? [node.expression, node.name]
          : [node.left, node.right];
        const owned = ts.isIdentifier(scope) ? namespaces.get(scope.text) : undefined;
        const row = owned?.find((entry) => {
          return entry.oldName === member.text;
        });

        if (row) {
          rename(member, row);
        }

        // A static member of the class: through its local name, or through a namespace import.
        const holder = ts.isIdentifier(scope)
          ? owners.get(scope.text)
          : ClassRename.namespaceOwner({ typescript: ts, node: scope, namespaces });
        const renamed = holder?.members?.[member.text];

        if (holder && renamed) {
          rename(member, holder, renamed);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(file);

    let output = source;

    const sortedEdits = [...edits.values()].sort((a, b) => {
      return b.start - a.start;
    });

    for (const edit of sortedEdits) {
      output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    }

    return { output, changed: output !== source, rewritten: edits.size, manual };
  }
}

/**
 * `devz codemod class-renames [paths...] [--write [--all] | --check] [--reverse]`: renames the classes IGNIS
 * renamed. It is a dry run unless `--write` is given. `--check` is the same dry run, and exits 1 while a file
 * would change.
 */
export class ClassRenamesCommand {
  static readonly USAGE = USAGE;

  /** A table of renames as a codemod under its own command name. */
  static ofRows(opts: {
    name: string;
    usage: string;
    rows: ReadonlyArray<IClassRename>;
  }): IFileCodemod {
    const { name, usage, rows } = opts;

    return {
      name,
      usage,
      isReversible: true,
      marks: ({ reverse }) => {
        return rows
          .filter((row) => {
            return !(reverse && row.keptByReverse);
          })
          .map((row) => {
            return reverse ? row.newName : row.oldName;
          });
      },
      rewrite: (input) => {
        return ClassRename.rewrite({ ...input, rows });
      },
    };
  }

  static async run(opts: {
    root: string;
    args: string[];
    /** Another codemod to run this way; the class renames by default. */
    codemod?: IFileCodemod;
  }): Promise<number> {
    const { root, args } = opts;
    const codemod =
      opts.codemod ??
      ClassRenamesCommand.ofRows({
        name: 'class-renames',
        usage: USAGE,
        rows: ClassRenameTable.ROWS,
      });

    if (args.includes(ClassRenameFlags.HELP) || args.includes(ClassRenameFlags.HELP_SHORT)) {
      CLIOutput.log(codemod.usage);

      return 0;
    }

    const flags = args.filter((argument) => {
      return argument.startsWith('-');
    });
    const paths = args.filter((argument) => {
      return !argument.startsWith('-');
    });
    const unknown = flags.filter((flag) => {
      return !ClassRenameFlags.isValid(flag);
    });

    if (unknown.length > 0) {
      CLIOutput.error(
        `devz codemod: unknown option ${unknown
          .map((flag) => {
            return `"${flag}"`;
          })
          .join(', ')}\n${codemod.usage}`,
      );

      return USAGE_ERROR_CODE;
    }

    const isWrite = flags.includes(ClassRenameFlags.WRITE);
    const isCheck = flags.includes(ClassRenameFlags.CHECK);
    const isReverse = flags.includes(ClassRenameFlags.REVERSE);

    if (isReverse && !codemod.isReversible) {
      CLIOutput.error(
        `devz codemod: ${codemod.name} has no ${ClassRenameFlags.REVERSE}\n${codemod.usage}`,
      );

      return USAGE_ERROR_CODE;
    }

    if (isWrite && isCheck) {
      CLIOutput.error(
        `devz codemod: ${ClassRenameFlags.WRITE} and ${ClassRenameFlags.CHECK} contradict each other\n${codemod.usage}`,
      );

      return USAGE_ERROR_CODE;
    }

    const refusal = CodemodFile.refusal({
      command: codemod.name,
      isWrite,
      isAll: flags.includes(ClassRenameFlags.ALL),
      paths,
    });

    if (refusal) {
      CLIOutput.error(`${refusal}\n${codemod.usage}`);

      return USAGE_ERROR_CODE;
    }

    let typescript: typeof import('typescript');

    try {
      const loaded = await import('typescript');
      typescript = loaded.default;
    } catch {
      CLIOutput.error('devz codemod: the "typescript" package is required to read your sources');

      return 1;
    }

    const names = codemod.marks({ reverse: isReverse });
    const targets = (paths.length > 0 ? paths : ['.']).map((path) => {
      return resolve(root, path);
    });
    let changedCount = 0;
    let renamedCount = 0;
    let refusedCount = 0;
    let manualCount = 0;
    const { noun, verb } = codemod.unit ?? {
      noun: 'name(s)',
      verb: codemod.isRemoval ? 'removed' : 'renamed',
    };

    for (const target of targets) {
      const files = CodemodFile.collect({ target });
      const dirty = isWrite ? CodemodFile.dirty({ target }) : undefined;

      if (files.length === 0 && paths.length > 0) {
        CLIOutput.warn(
          `devz codemod: no source files under "${relative(root, target) || target}" (git ignores the path, or it holds none): nothing was read`,
        );
      }

      for (const file of files) {
        const source = readFileSync(file, 'utf8');

        if (
          !names.some((name) => {
            return source.includes(name);
          })
        ) {
          continue;
        }

        const result = codemod.rewrite({
          typescript,
          fileName: file,
          source,
          reverse: isReverse,
        });
        const shown = relative(root, file).split('\\').join('/') || file;

        manualCount += result.manual.length;

        for (const entry of result.manual) {
          CLIOutput.log(`manual  ${shown}:${entry.line}  ${entry.note}`);
        }

        for (const entry of result.info ?? []) {
          CLIOutput.log(`review  ${shown}:${entry.line}  ${entry.note}`);
        }

        if (!result.changed) {
          continue;
        }

        if (dirty?.has(file)) {
          refusedCount += 1;
          CLIOutput.warn(
            `refused  ${shown}  has local changes (commit, stash or "git add" them, then run again)`,
          );
          continue;
        }

        changedCount += 1;
        renamedCount += result.rewritten;
        CLIOutput.log(
          `${isWrite ? 'changed' : 'would change'}  ${shown}  (${result.rewritten} ${noun})`,
        );

        if (isWrite) {
          writeFileSync(file, result.output);
        }
      }
    }

    CLIOutput.log(
      `devz codemod ${codemod.name}: ${changedCount} file(s) ${isWrite ? 'changed' : 'would change'}, ${renamedCount} ${noun} ${isWrite ? verb : `would be ${verb}`}` +
        (refusedCount > 0 ? `, ${refusedCount} refused` : ''),
    );

    if (!isWrite && changedCount > 0) {
      CLIOutput.log(
        `Nothing was written. Run again with ${ClassRenameFlags.WRITE} to apply, then run your typecheck.`,
      );
    }

    if (isWrite && refusedCount > 0) {
      return 1;
    }

    return isCheck && changedCount + manualCount > 0 ? 1 : 0;
  }
}
