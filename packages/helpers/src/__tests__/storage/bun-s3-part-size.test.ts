import { SizeUnits } from '#src/common/constants/size';
import { BunS3Helper } from '#src/modules/storage/bun-s3/index';
import { describe, expect, test } from 'bun:test';

const build = (partSize?: { value: number; unit: 'byte' | 'kilobyte' | 'megabyte' }) => {
  return new BunS3Helper({
    accessKey: 'AK',
    secretKey: 'SK',
    endpoint: { default: 'http://minio:9000' },
    partSize,
  });
};

describe('BunS3Helper partSize', () => {
  test('an ISize reaches Bun as whole bytes', () => {
    const helper = build({ value: 5, unit: SizeUnits.MEGABYTE });

    expect(Reflect.get(helper, 'transfer').partSize).toBe(5 * 1024 * 1024);
  });

  test('an unset partSize leaves Bun default in force', () => {
    expect(Reflect.get(build(), 'transfer').partSize).toBeUndefined();
  });

  test('a malformed size is refused naming the option', () => {
    expect(() => {
      return build({ value: -5, unit: SizeUnits.MEGABYTE });
    }).toThrow('partSize');
    expect(() => {
      return build({ value: Number.NaN, unit: SizeUnits.BYTE });
    }).toThrow('partSize');
  });
});
