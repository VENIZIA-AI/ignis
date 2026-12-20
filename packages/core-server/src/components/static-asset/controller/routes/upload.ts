import type { TRouteContext } from '#src/controllers/index';
import { z } from '@hono/zod-openapi';
import {
  BaseStorageHelper,
  type IUploadFile,
  type IUploadResult,
  Multipart,
  type TUploadNaming,
} from '@venizia/ignis-helpers';
import { HTTP, SizeUnits } from '@venizia/ignis-helpers/common';
import { getError, UUIDHelper } from '@venizia/ignis-helpers/core';
import {
  StaticAssetErrors,
  StaticAssetMetaLinkCodes,
  StaticAssetRouteKeys,
  type TStaticAssetObjectKeyResolver,
  type TStaticAssetUploadLabels,
} from '../../common/index.ts';
import { StaticAssetLimit } from '../../common/limits.ts';
import { StaticAssetKeyScope } from '../../objects/key-scope.ts';
import { StaticAssetMetaLink } from '../../objects/meta-link.ts';
import {
  type IStaticAssetRoute,
  type IStaticAssetRouteEnv,
  StaticAssetFeatures,
  StaticAssetRoute,
} from './context.ts';
import { StaticAssetDefinition } from './definition.ts';
import { StaticAssetLabel, UploadLabelsSchema } from './labels.ts';
import { MetaLinkRowSchema } from './objects.ts';
import { StaticAssetRouteOptions } from './options.ts';

const MultipartBodySchema = z.object({
  files: z.union([z.instanceof(File), z.array(z.instanceof(File))]).openapi({
    type: 'array',
    items: { type: 'string', format: 'binary' },
  }),
  ...UploadLabelsSchema.shape,
  folderPath: z.string().optional().openapi({
    description: 'Target folder path for uploaded files (e.g., "photos/2024")',
    example: 'photos/2024',
  }),
});

/** What an upload or a commit says about the MetaLink row: the row, or a code when only the row failed. */
export const MetaLinkOutcomeSchema = z
  .union([z.object({ data: MetaLinkRowSchema }), z.object({ error: z.string() })])
  .optional();

class StaticAssetUploadHandler {
  /**
   * Built per request: the hook is offered the bucket, which only the route knows. The default key is
   * `<keyPrefix><folder>/<uuid>/<name>`. A hook's key is checked against the scope, never rewritten: the
   * application may record that key elsewhere.
   */
  static buildNaming(opts: {
    env: IStaticAssetRouteEnv;
    bucketName: string;
    objectKey?: TStaticAssetObjectKeyResolver;
  }) {
    const { env, bucketName, objectKey } = opts;
    const { helper, keyPrefix } = env;

    return (naming: { file: TUploadNaming }) => {
      // The component's own name: the original name must stay one segment.
      if (!objectKey && !helper.isValidSegment({ segment: naming.file.originalName })) {
        throw getError({ message: '[upload] Invalid original file name' });
      }

      // A uuid folder right before the name, as the direct upload has: two uploads of one name never overwrite each other, and the caller's folder still groups the keys.
      const normalized = BaseStorageHelper.normalizeObjectName(naming);
      const nameStart = normalized.lastIndexOf('/') + 1;
      const defaultKey = `${keyPrefix ?? ''}${normalized.slice(0, nameStart)}${UUIDHelper.getInstance().v4()}/${normalized.slice(nameStart)}`;
      const key = objectKey
        ? objectKey({ bucket: { name: bucketName }, file: naming.file, defaultKey })
        : defaultKey;

      if (!StaticAssetKeyScope.isInScope({ key, keyPrefix })) {
        throw getError({
          error: StaticAssetErrors.OBJECT_KEY_OUT_OF_SCOPE,
          message: `Object key is outside the key prefix of this entry | key: ${key} | keyPrefix: ${keyPrefix}`,
        });
      }

      return key;
    };
  }

  static async recordMetaLinks(opts: {
    env: IStaticAssetRouteEnv;
    uploaded: IUploadResult[];
    labels: TStaticAssetUploadLabels;
  }): Promise<IUploadResult[]> {
    const { env, uploaded, labels } = opts;
    const { helper, metaLink } = env;

    if (!metaLink) {
      return uploaded;
    }

    const results: IUploadResult[] = [];

    for (const uploadResult of uploaded) {
      try {
        const fileStat = await helper.getStat({
          bucket: uploadResult.bucket,
          object: uploadResult.object,
        });
        const data = await StaticAssetMetaLink.createRow({
          metaLink,
          helper,
          storage: env.storage,
          uploadResult,
          fileStat,
          labels,
        });

        results.push({ ...uploadResult, metaLink: { data } });
      } catch (error) {
        env.logger
          .for('UPLOAD')
          .error(
            'Failed to create MetaLink | objectName: %s | Error: %s',
            uploadResult.object.key,
            error,
          );
        // A CODE, never the driver text: this 200 bypasses the error middleware that strips
        // `detail`/`table`/`constraint`. The real error is logged in full above.
        results.push({
          ...uploadResult,
          metaLink: { error: StaticAssetMetaLinkCodes.CREATE_FAILED },
        });
      }
    }

    return results;
  }

  static async handle(opts: { ctx: TRouteContext; env: IStaticAssetRouteEnv }) {
    const { ctx, env } = opts;
    const serverUpload = StaticAssetRoute.requireFeature({
      value: env.serverUpload,
      feature: StaticAssetFeatures.SERVER_UPLOAD,
    });
    // The route's body limit already resolved the limits for this request: the same answer is read back.
    const [{ bucket }, limits] = await Promise.all([
      StaticAssetRoute.resolveTarget({ ctx, env }),
      StaticAssetLimit.serverUpload({ context: ctx, serverUpload }),
    ]);

    // eslint-disable-next-line @venizia/prefer-promise-all -- the target is validated before the request body is read: an upload for a rejected target is never buffered
    const { files, fields } = await Multipart.read({
      context: ctx,
      maxFiles: limits.maxFiles,
    });
    const labels = StaticAssetLabel.parse({ fields });
    const folderPath = fields.folderPath || undefined;

    const uploadFiles: IUploadFile[] = files.map((file) => {
      const { buffer } = file;

      if (!buffer?.length) {
        throw getError({
          error: StaticAssetErrors.FILE_EMPTY,
          message: `Empty file content | name: ${file.originalname}`,
        });
      }

      // Authoritative: `buffer.length`, not the client-declared `size`.
      if (limits.maxBytes !== undefined && buffer.length > limits.maxBytes) {
        throw getError({
          error: StaticAssetErrors.UPLOAD_TOO_LARGE,
          message: `File ${file.originalname} of ${buffer.length} bytes exceeds the maximum of ${limits.maxBytes}`,
        });
      }

      return {
        originalName: file.originalname,
        mimetype: file.mimetype,
        buffer,
        size: file.size,
        encoding: file.encoding,
        folderPath,
      };
    });

    const uploaded = await env.helper.upload({
      bucket,
      files: uploadFiles,
      normalizeNameFn: StaticAssetUploadHandler.buildNaming({
        env,
        bucketName: bucket.name,
        objectKey: serverUpload.objectKey,
      }),
      normalizeLinkFn: env.link,
      // The storage checks the caller's folders against `maxFolderDepth`, and the finished key, scope included, against the deeper bound.
      maxFolderDepth: env.maxFolderDepth,
      maxKeyDepth: env.objectKeyMaxDepth,
    });
    const results = await StaticAssetUploadHandler.recordMetaLinks({ env, uploaded, labels });

    return ctx.json(results, HTTP.ResultCodes.RS_2.Ok);
  }
}

export const uploadRoute: IStaticAssetRoute = {
  key: StaticAssetRouteKeys.UPLOAD,
  feature: StaticAssetFeatures.SERVER_UPLOAD,
  build: (env) => {
    return {
      config: StaticAssetDefinition.multipart({
        method: HTTP.Methods.POST,
        path: '/objects',
        body: MultipartBodySchema,
        response: z.array(
          z.object({
            bucket: z.object({ name: z.string() }),
            object: z.object({ key: z.string(), size: z.number(), contentType: z.string() }),
            link: z.string(),
            metaLink: MetaLinkOutcomeSchema,
          }),
        ),
      }),
      handler: (ctx) => {
        return StaticAssetUploadHandler.handle({ ctx, env });
      },
    };
  },
  // The route's body validator reads the whole multipart body, so the body limit has to run before it.
  middleware: ({ env, own }) => {
    const { serverUpload } = env;

    return serverUpload?.maxSize === undefined
      ? own
      : StaticAssetRouteOptions.appendBodyLimit({
          middleware: own,
          resolve: async (context) => {
            const { maxBytes, maxFiles } = await StaticAssetLimit.serverUpload({
              context,
              serverUpload,
            });

            return StaticAssetRouteOptions.ceiling({
              maxSize: { value: maxBytes ?? 0, unit: SizeUnits.BYTE },
              maxFiles,
            });
          },
        });
  },
};
