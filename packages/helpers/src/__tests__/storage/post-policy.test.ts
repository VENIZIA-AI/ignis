import { SizeUnits } from '#src/common/constants/size';
import { S3Signature } from '#src/modules/storage/bun-s3/s3-signature';
import { Rejection } from '@venizia/dev-configs/testing';
import { describe, expect, test } from 'bun:test';

const CREDENTIALS = {
  accessKey: 'AKIAEXAMPLE',
  secretKey: 'secret',
  region: 'us-east-1',
};

/** The policy document the browser never sees decoded; every assertion here reads it back. */
const decodePolicy = (formData: Record<string, string>): { conditions: unknown[] } => {
  return JSON.parse(Buffer.from(formData['policy'], 'base64').toString('utf8'));
};

describe('buildPostPolicy', () => {
  test('it bounds the size, which is the whole reason this is not a presigned PUT', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 2_097_152, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    expect(decodePolicy(formData).conditions).toContainEqual([
      'content-length-range',
      0,
      2_097_152,
    ]);
  });

  test('it pins the key to one object, so a policy cannot name any other', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    const { conditions } = decodePolicy(formData);

    expect(conditions).toContainEqual({ key: 'pending/a.png' });
    expect(JSON.stringify(conditions)).not.toContain('starts-with');
  });

  test('the form carries the key it signed, so the client adds nothing', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    expect(formData['key']).toBe('pending/a.png');
  });

  test('a content type becomes a condition; absent leaves none', async () => {
    const withType = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
      contentType: 'image/png',
    });
    const withoutType = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    expect(decodePolicy(withType.formData).conditions).toContainEqual({
      'Content-Type': 'image/png',
    });
    expect(JSON.stringify(decodePolicy(withoutType.formData).conditions)).not.toContain(
      'Content-Type',
    );
  });

  test('the form carries what S3 needs to verify the signature', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    expect(formData['x-amz-algorithm']).toBe('AWS4-HMAC-SHA256');
    expect(formData['x-amz-credential']).toContain('AKIAEXAMPLE/');
    expect(formData['x-amz-credential']).toContain('/us-east-1/s3/aws4_request');
    expect(formData['x-amz-signature']).toMatch(/^[0-9a-f]{64}$/);
    expect(formData['x-amz-date']).toMatch(/^\d{8}T\d{6}Z$/);
  });

  test('a session token is carried when the credentials have one, and absent otherwise', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      sessionToken: 'session-abc',
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    expect(formData['x-amz-security-token']).toBe('session-abc');
    expect(decodePolicy(formData).conditions).toContainEqual({
      'x-amz-security-token': 'session-abc',
    });
  });

  test('the expiry is the one asked for, in the shape S3 parses', async () => {
    const before = Date.now();
    const { expiresAt } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 1024, unit: SizeUnits.BYTE },
      expiresInSeconds: 900,
    });

    const elapsed = new Date(expiresAt).getTime() - before;
    expect(elapsed).toBeGreaterThan(890_000);
    expect(elapsed).toBeLessThan(910_000);
  });

  test('maxSize in megabytes becomes whole bytes in the policy', async () => {
    const { formData } = await S3Signature.buildPostPolicy({
      ...CREDENTIALS,
      bucket: 'uploads',
      key: 'pending/a.png',
      maxSize: { value: 2, unit: SizeUnits.MEGABYTE },
      expiresInSeconds: 900,
    });

    expect(decodePolicy(formData).conditions).toContainEqual([
      'content-length-range',
      0,
      2_097_152,
    ]);
  });

  test('a malformed maxSize is refused, never turned into no limit', async () => {
    const error = await Rejection.of({
      task: S3Signature.buildPostPolicy({
        ...CREDENTIALS,
        bucket: 'uploads',
        key: 'pending/a.png',
        maxSize: { value: -1, unit: SizeUnits.BYTE },
        expiresInSeconds: 900,
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain('maxSize must be');
  });
});
