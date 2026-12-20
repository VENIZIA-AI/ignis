import { MailDefaults } from '#src/components/mail/common/constants';
import type { TMailOptions } from '#src/components/mail/common/types/options';
import type { TStaticAssetServerUploadOptions } from '#src/components/static-asset/common/types';
import type { IGRPCLimits } from '#src/controllers/grpc/common/types';
import { SizeMultipliers } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

/** Each `@ts-expect-error` fails the typecheck the day its `?: never` line is deleted. */
describe('the old byte keys are refused by the types', () => {
  test('serverUpload, mail and the gRPC limits', () => {
    // @ts-expect-error maxBytes was renamed maxSize
    const upload: TStaticAssetServerUploadOptions = { use: true, maxBytes: 1 };
    // @ts-expect-error maxAttachmentBytes was renamed maxAttachmentSize
    const mail: Partial<TMailOptions> = { maxAttachmentBytes: 1 };
    // @ts-expect-error messageSize was renamed maxMessageSize
    const limits: IGRPCLimits = { messageSize: 1 };

    expect([upload, mail, limits]).toHaveLength(3);
  });
});

describe('the defaults keep their old byte values', () => {
  test('the mail attachment cap is 25 MiB', () => {
    expect(SizeMultipliers.toBytes(MailDefaults.MAX_ATTACHMENT_SIZE)).toBe(25 * 1024 * 1024);
  });
});
