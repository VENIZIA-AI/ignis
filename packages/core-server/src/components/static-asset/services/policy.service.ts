import { StaticAssetLimit } from '../common/limits.ts';
import { Echo, type IPostPolicy, type IStorageHelper } from '@venizia/ignis-helpers';
import type { IDuration } from '@venizia/ignis-helpers/common';
import {
  DurationMultipliers,
  Resolver,
  SizeMultipliers,
  SizeUnits,
} from '@venizia/ignis-helpers/common';
import type { TValueOrAsyncResolver } from '@venizia/ignis-helpers/common';
import { getError, UUIDHelper } from '@venizia/ignis-helpers/core';
import { BaseService } from '@venizia/ignis-kernel';
import type { TRouteContext } from '#src/controllers/index';
import { StaticAssetDefaults, StaticAssetErrors, StaticAssetTokenStages } from '../common/index.ts';
import { StaticAssetCommitToken } from '../commit/commit-token.ts';
import type {
  TStaticAssetDirectUploadOptions,
  TStaticAssetUploadPolicyRequest,
} from '../common/index.ts';
import { StaticAssetKeyScope } from '../objects/key-scope.ts';

const MAX_TOKEN_METADATA = SizeMultipliers.requireBytes({
  size: StaticAssetDefaults.MAX_TOKEN_METADATA_SIZE,
  name: 'StaticAssetDefaults.MAX_TOKEN_METADATA_SIZE',
});

/** What the client posts to the storage, plus the key it lands under and the token that commits it. */
export type TStaticAssetUploadPolicy = IPostPolicy & { objectName: string; commitToken: string };

/** What an `StaticAssetUploadPolicyService` needs, all of it one options entry already carries. */
export interface IStaticAssetUploadPolicyServiceOptions {
  /** Names the logger; the controller's own name is the usual value. */
  scope: string;
  helper: IStorageHelper;
  /** A policy names ONE bucket, so a direct upload has no bucket in its URL. */
  bucket: TValueOrAsyncResolver<string>;
  /** The entry's `keyPrefix` as configured; normalized here the way the controller does. Required: it keeps the pending prefix out of everything the routes serve. */
  keyPrefix: string;
  directUpload: Pick<
    TStaticAssetDirectUploadOptions,
    'maxSize' | 'expires' | 'secretKey' | 'pendingPrefix'
  >;
}

/**
 * Signs the permission for a browser to post bytes straight to storage: the body of the
 * `upload-policy` route, callable without a request.
 *
 * Authorization is NOT here. A policy is a write credential, and who may ask for one is the route's
 * `directUpload.authorize`; code that calls this service has decided that for itself.
 */
export class StaticAssetUploadPolicyService extends BaseService {
  private readonly options: IStaticAssetUploadPolicyServiceOptions;
  private readonly policyKeyPrefix: string;
  private readonly commitLifetimeMs?: number;

  constructor(opts: IStaticAssetUploadPolicyServiceOptions) {
    super({ scope: opts.scope });

    this.options = opts;
    this.commitLifetimeMs = StaticAssetUploadPolicyService.resolveCommitLifetimeMs({
      scope: opts.scope,
      commit: opts.directUpload.expires?.commit,
    });
    this.policyKeyPrefix = StaticAssetKeyScope.resolveDirectUploadPrefixes({
      keyPrefix: opts.keyPrefix,
      pendingPrefix: opts.directUpload.pendingPrefix,
      helper: opts.helper,
      scope: opts.scope,
    }).policyKeyPrefix;
  }

  /** `undefined` when `expires.commit` is not set: the token then dies with the policy. */
  private static resolveCommitLifetimeMs(opts: {
    scope: string;
    commit?: IDuration;
  }): number | undefined {
    const { scope, commit } = opts;

    if (commit === undefined) {
      return undefined;
    }

    const lifetimeMs = DurationMultipliers.toMilliseconds(commit);

    if (lifetimeMs === null || lifetimeMs <= 0) {
      throw getError({
        message: `[${scope}] directUpload.expires.commit is not a usable duration | unit: ${commit.unit} | value: ${commit.value}`,
      });
    }

    return lifetimeMs;
  }

  /**
   * One signed policy per file. A size over `maxSize`, a name that is not one valid key segment and
   * `metadata` over the cap are refused before any policy is signed. `files[].metadata` is what the
   * token signs: the caller has already decided it (the route runs `resolvers.metadata`).
   */
  async issuePolicies(opts: {
    files: TStaticAssetUploadPolicyRequest['files'];
    owner: string;
    context?: TRouteContext;
  }): Promise<TStaticAssetUploadPolicy[]> {
    const { helper, bucket, directUpload } = this.options;
    // Resolved once for the whole request, before any file is looked at.
    const [bucketName, maxBytes] = await Promise.all([
      Resolver.resolveValueAsync({ value: bucket }),
      StaticAssetLimit.resolveBytes({
        limit: directUpload.maxSize,
        context: opts.context,
        name: 'directUpload.maxSize',
      }),
    ]);

    const policies: TStaticAssetUploadPolicy[] = [];

    for (const file of opts.files) {
      if (file.size !== undefined && file.size > maxBytes) {
        throw getError({
          error: StaticAssetErrors.UPLOAD_TOO_LARGE,
          message: `File '${file.fileName}' is ${file.size} bytes, over the ${maxBytes} the policy allows`,
        });
      }

      if (!helper.isValidSegment({ segment: file.fileName })) {
        throw getError({
          error: StaticAssetErrors.OBJECT_NAME_INVALID,
          message: `File name is not one valid key segment | fileName: ${Echo.safe({ value: file.fileName })}`,
        });
      }

      const metadata = file.metadata ?? {};

      if (Buffer.byteLength(JSON.stringify(metadata)) > MAX_TOKEN_METADATA) {
        throw getError({
          error: StaticAssetErrors.UPLOAD_METADATA_INVALID,
          message: `Metadata of '${file.fileName}' is over ${MAX_TOKEN_METADATA} bytes`,
        });
      }

      // Generated, never taken from the caller: a key the caller picks is a key the caller
      // can collide with, and the pending object is the one thing a policy authorizes.
      const objectName = `${this.policyKeyPrefix}${UUIDHelper.getInstance().v4()}/${file.fileName}`;
      const policy = await helper.presignPost({
        bucket: { name: bucketName },
        object: { key: objectName },
        maxSize: { value: maxBytes, unit: SizeUnits.BYTE },
        contentType: file.contentType,
        expiresIn: directUpload.expires?.upload,
      });

      policies.push({
        ...policy,
        objectName,
        commitToken: StaticAssetCommitToken.build({
          payload: {
            bucket: { name: bucketName },
            object: { key: objectName },
            expiresAt:
              this.commitLifetimeMs === undefined
                ? new Date(policy.expiresAt).getTime()
                : Date.now() + this.commitLifetimeMs,
            owner: opts.owner,
            metadata,
            stage: StaticAssetTokenStages.ISSUED,
          },
          secretKey: directUpload.secretKey,
        }),
      });
    }

    return policies;
  }
}
