import { BaseRESTController } from '#src/controllers/index';
import { controller as controllerDecorator } from '#src/metadata/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TStaticAssetEntry } from '../common/index.ts';
import { StaticAssetEntry } from '../component/entry.ts';
import type { TMetaLinkCompatibleSchema, TMetaLinkSchema } from '../models/index.ts';
import type {
  StaticAssetUploadCommitService,
  StaticAssetUploadPolicyService,
} from '../services/index.ts';
import { StaticAssetRouteTable } from './routes/table.ts';

/** Input of `StaticAssetControllerFactory.build`: one entry of `TStaticAssetComponentOptions` and its key. */
export interface IStaticAssetControllerOptions<
  Schema extends TMetaLinkCompatibleSchema = TMetaLinkSchema,
> {
  /** The entry's key in the options object: the controller's name is derived from it. */
  key: string;
  entry: TStaticAssetEntry<Schema>;

  /** What the direct upload routes run: the instances the component bound, so an application service resolving them from the container and the routes share them. Required when the entry turns `directUpload` on. */
  policyService?: Pick<StaticAssetUploadPolicyService, 'issuePolicies'>;
  commitService?: Pick<StaticAssetUploadCommitService<Schema>, 'commit' | 'validate'>;
}

/** Builds the REST controller class for a static asset entry. */
export class StaticAssetControllerFactory {
  /** Resolves the entry, then builds its controller. */
  static build<Schema extends TMetaLinkCompatibleSchema = TMetaLinkSchema>(
    opts: IStaticAssetControllerOptions<Schema>,
  ) {
    const { policyService, commitService } = opts;
    const { directUpload, ...resolved } = StaticAssetEntry.resolve({
      key: opts.key,
      entry: opts.entry,
    });
    const { name, basePath, helper, extend } = resolved;

    if (directUpload && (!policyService || !commitService)) {
      throw getError({
        message: `[${name}] directUpload needs policyService and commitService | the component builds and binds them; a caller of StaticAssetControllerFactory.build passes its own`,
      });
    }

    const env = {
      ...resolved,
      directUpload: directUpload &&
        policyService &&
        commitService && { ...directUpload, policyService, commitService },
    };

    @controllerDecorator({ path: basePath })
    class GeneratedStaticAssetController extends BaseRESTController {
      constructor() {
        super({ scope: name, path: basePath });
      }

      override binding(): TValueOrPromise<void> {
        // First, so a literal path can win over the built-in catch-all `rawObjectPath` registers.
        extend?.before?.({ controller: this, helper, basePath });

        StaticAssetRouteTable.register({
          controller: this,
          env: { ...env, logger: this.logger },
        });

        // Last, so a built-in route always wins a path collision with an application's own.
        extend?.after?.({ controller: this, helper, basePath });
      }
    }

    Object.defineProperty(GeneratedStaticAssetController, 'name', {
      value: name,
      configurable: true,
    });

    return GeneratedStaticAssetController;
  }
}
