import type { TRouteContext } from '#src/controllers/index';
import { z } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import {
  StaticAssetDefaults,
  StaticAssetErrors,
  StaticAssetRouteKeys,
  type TStaticAssetUploadPolicyFile,
  type TStaticAssetUploadPolicyRequest,
} from '../../common/index.ts';
import { StaticAssetLimit } from '../../common/limits.ts';
import {
  type IStaticAssetRoute,
  type IStaticAssetRouteEnv,
  StaticAssetFeatures,
  StaticAssetRoute,
} from './context.ts';
import { StaticAssetDefinition } from './definition.ts';
import { StaticAssetLabel, UploadLabelsSchema } from './labels.ts';
import { MetaLinkOutcomeSchema } from './upload.ts';

class StaticAssetDirectUploadGuard {
  static require(opts: { env: IStaticAssetRouteEnv }) {
    return StaticAssetRoute.requireFeature({
      value: opts.env.directUpload,
      feature: StaticAssetFeatures.DIRECT_UPLOAD,
    });
  }

  /** First on every direct upload route: nothing below runs for a caller who may not use direct upload. Returns the owner the token is signed for or checked against. */
  static async guard(opts: {
    ctx: TRouteContext;
    direct: ReturnType<typeof StaticAssetDirectUploadGuard.require>;
  }): Promise<string> {
    const { ctx, direct } = opts;
    const isAuthorized = await direct.authorize({ context: ctx });

    if (!isAuthorized) {
      throw getError({ error: StaticAssetErrors.UPLOAD_NOT_AUTHORIZED });
    }

    return direct.resolvers.owner({ context: ctx });
  }

  /** What the token signs for each file: only what the application's resolver returns, never the client's hint itself. */
  static resolveFiles(opts: {
    ctx: TRouteContext;
    direct: ReturnType<typeof StaticAssetDirectUploadGuard.require>;
    files: TStaticAssetUploadPolicyFile[];
  }): Promise<TStaticAssetUploadPolicyFile[]> {
    const { ctx, direct, files } = opts;
    const resolve = direct.resolvers.metadata;

    return Promise.all(
      files.map(async (file) => {
        if (!resolve) {
          if (file.metadata) {
            throw getError({
              error: StaticAssetErrors.UPLOAD_METADATA_INVALID,
              message: 'This upload takes no metadata from the client',
            });
          }

          return { ...file, metadata: {} };
        }

        const metadata = await resolve({ context: ctx, file });

        return { ...file, metadata };
      }),
    );
  }
}

const CommitTokenSchema = z.object({ commitToken: z.string().min(1) });

const uploadPolicy: IStaticAssetRoute = {
  key: StaticAssetRouteKeys.UPLOAD_POLICY,
  feature: StaticAssetFeatures.DIRECT_UPLOAD,
  build: (env) => {
    const direct = StaticAssetDirectUploadGuard.require({ env });

    return {
      config: StaticAssetDefinition.json({
        method: HTTP.Methods.POST,
        path: '/upload-policy',
        body: z.object({
          files: z.array(
            z.object({
              fileName: z.string().min(1),
              contentType: z.string().optional(),
              size: z.number().int().nonnegative().optional(),
              metadata: z.record(z.string(), z.string()).optional(),
            }),
          ),
        }),
        response: z.array(
          z.object({
            postURL: z.string(),
            formData: z.record(z.string(), z.string()),
            objectName: z.string(),
            commitToken: z.string(),
            expiresAt: z.string(),
          }),
        ),
        description: 'One signed POST policy per file, plus the token its commit is claimed with',
      }),
      handler: async (ctx) => {
        const owner = await StaticAssetDirectUploadGuard.guard({ ctx, direct });
        const { files } = ctx.req.valid<TStaticAssetUploadPolicyRequest>('json');
        const maxFiles = await StaticAssetLimit.resolveCount({
          limit: direct.maxFiles ?? StaticAssetDefaults.MAX_UPLOAD_FILES,
          context: ctx,
          name: 'directUpload.maxFiles',
        });

        if (files.length > maxFiles) {
          throw getError({
            error: StaticAssetErrors.UPLOAD_TOO_MANY_FILES,
            message: `${files.length} files named, over the ${maxFiles} this request may name`,
          });
        }

        const resolved = await StaticAssetDirectUploadGuard.resolveFiles({ ctx, direct, files });
        const policies = await direct.policyService.issuePolicies({
          files: resolved,
          owner,
          context: ctx,
        });

        return ctx.json(policies, HTTP.ResultCodes.RS_2.Ok);
      },
    };
  },
};

const uploadCommit: IStaticAssetRoute = {
  key: StaticAssetRouteKeys.UPLOAD_COMMIT,
  feature: StaticAssetFeatures.DIRECT_UPLOAD,
  build: (env) => {
    const direct = StaticAssetDirectUploadGuard.require({ env });

    return {
      config: StaticAssetDefinition.json({
        method: HTTP.Methods.POST,
        path: '/upload-commit',
        // The labels sit beside the token, not inside it: the token is an HMAC over
        // { bucket, key, expiresAt } and deliberately carries no business fields.
        body: CommitTokenSchema.extend(UploadLabelsSchema.shape),
        response: z.object({
          bucket: z.object({ name: z.string() }),
          object: z.object({ key: z.string() }),
          owner: z.string(),
          metadata: z.record(z.string(), z.string()),
          link: z.string(),
          metaLink: MetaLinkOutcomeSchema,
        }),
        description: 'The object at its final key, copied out of the pending prefix',
      }),
      handler: async (ctx) => {
        const owner = await StaticAssetDirectUploadGuard.guard({ ctx, direct });
        const { commitToken, ...fields } = ctx.req.valid<{ commitToken: string }>('json');
        const labels = StaticAssetLabel.parse({ fields });
        const result = await direct.commitService.commit({
          token: commitToken,
          owner,
          labels,
        });

        return ctx.json(result, HTTP.ResultCodes.RS_2.Ok);
      },
    };
  },
};

/** Only with a `validation`: the application adds logic, never a route of its own. */
const uploadValidate: IStaticAssetRoute = {
  key: StaticAssetRouteKeys.UPLOAD_VALIDATE,
  feature: StaticAssetFeatures.VALIDATION,
  build: (env) => {
    const direct = StaticAssetDirectUploadGuard.require({ env });
    const validation = StaticAssetRoute.requireFeature({
      value: direct.validation,
      feature: StaticAssetFeatures.VALIDATION,
    });

    return {
      config: StaticAssetDefinition.json({
        method: HTTP.Methods.POST,
        path: '/upload-validate',
        body: CommitTokenSchema,
        response: z.object({
          isValid: z.boolean(),
          issues: z.array(validation.issueSchema),
          commitToken: z.string().optional().openapi({
            description: 'Present only when the file is valid: commit with this token',
          }),
        }),
        description:
          'Whether the pending file may be committed, the issues found, and the token to commit it with',
      }),
      handler: async (ctx) => {
        const owner = await StaticAssetDirectUploadGuard.guard({ ctx, direct });
        const { commitToken } = ctx.req.valid<{ commitToken: string }>('json');

        const result = await direct.commitService.validate({ token: commitToken, owner });

        return ctx.json(result, HTTP.ResultCodes.RS_2.Ok);
      },
    };
  },
};

export const directUploadRoutes: IStaticAssetRoute[] = [uploadPolicy, uploadCommit, uploadValidate];
