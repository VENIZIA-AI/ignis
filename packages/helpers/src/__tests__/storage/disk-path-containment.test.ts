/**
 * `upload` has validated its normalized name since the beginning; the READ and DELETE paths did not,
 * so a caller reaching the helper directly could step outside the bucket. These are the exploits.
 */

import { HTTP } from '#src/common/constants/index';
import { ApplicationError } from '#src/modules/error/index';
import { DiskHelper } from '#src/modules/storage/disk/index';
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const roots: string[] = [];

const buildStorage = (): { root: string; helper: DiskHelper } => {
  const root = mkdtempSync(join(tmpdir(), 'disk-containment-'));
  roots.push(root);

  mkdirSync(join(root, 'images'), { recursive: true });
  writeFileSync(join(root, 'outside.txt'), 'not-yours');

  return { root, helper: new DiskHelper({ basePath: root }) };
};

const captureError = async (opts: { task: Promise<unknown> }): Promise<string> => {
  try {
    await opts.task;

    return '';
  } catch (error) {
    return (error as Error).message;
  }
};

afterEach(() => {
  const rootsList = roots.splice(0);

  for (const root of rootsList) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('DiskHelper - an object name cannot leave its bucket', () => {
  const escapes = ['../outside.txt', '../../outside.txt', 'nested/../../outside.txt'];

  test.each(escapes)('getObject rejects %s', async (name) => {
    const { helper } = buildStorage();

    const message = await captureError({
      task: helper.getObject({ bucket: { name: 'images' }, object: { key: name } }),
    });

    expect(message).toContain('Invalid object name');
  });

  test.each(escapes)('getStat rejects %s', async (name) => {
    const { helper } = buildStorage();

    const message = await captureError({
      task: helper.getStat({ bucket: { name: 'images' }, object: { key: name } }),
    });

    expect(message).toContain('Invalid object name');
  });

  test('removeObject rejects an escape and leaves the outside file alone', async () => {
    const { root, helper } = buildStorage();

    const message = await captureError({
      task: helper.removeObject({ bucket: { name: 'images' }, object: { key: '../outside.txt' } }),
    });

    expect(message).toContain('Invalid object name');
    expect(existsSync(join(root, 'outside.txt'))).toBe(true);
  });

  test('a bucket name cannot leave the storage root either', async () => {
    const { helper } = buildStorage();

    const message = await captureError({
      task: helper.getStat({ bucket: { name: '../..' }, object: { key: 'outside.txt' } }),
    });

    expect(message).toContain('Invalid bucket name');
  });

  test('an ordinary nested object still resolves', async () => {
    const { root, helper } = buildStorage();
    mkdirSync(join(root, 'images', 'photos'), { recursive: true });
    writeFileSync(join(root, 'images', 'photos', 'a.png'), 'ok');

    const stat = await helper.getStat({
      bucket: { name: 'images' },
      object: { key: 'photos/a.png' },
    });

    expect(stat.size).toBe(2);
  });
});

describe('DiskHelper - a write cannot leave its bucket either', () => {
  const body = () => {
    return new Blob(['payload']);
  };

  test.each([
    '../outside.txt',
    '../../escaped.txt',
    'nested/../../escaped.txt',
    '/etc/escaped.txt',
  ])('writeStream rejects the key %s and writes nothing outside the base path', async (key) => {
    const { root, helper } = buildStorage();

    const message = await captureError({
      task: helper.writeStream({ bucket: { name: 'images' }, object: { key }, source: body() }),
    });

    expect(message).toContain('Invalid object name');
    expect(existsSync(join(root, '..', 'escaped.txt'))).toBe(false);
    expect(existsSync(join(root, 'escaped.txt'))).toBe(false);
  });

  test.each(['../outside', '..', 'a/b', '.hidden/../x'])(
    'writeStream rejects the bucket %s',
    async (name) => {
      const { root, helper } = buildStorage();

      const message = await captureError({
        task: helper.writeStream({
          bucket: { name },
          object: { key: 'file.txt' },
          source: body(),
        }),
      });

      expect(message).toContain('Invalid bucket name');
      expect(existsSync(join(root, '..', 'outside'))).toBe(false);
    },
  );

  test('writeStream applies the folder depth it is given, as upload does', async () => {
    const { root, helper } = buildStorage();

    const message = await captureError({
      task: helper.writeStream({
        bucket: { name: 'images' },
        object: { key: 'd1/d2/d3/d4/file.txt' },
        source: body(),
        maxFolderDepth: 1,
      }),
    });

    expect(message).toContain('Invalid object name');
    expect(existsSync(join(root, 'images', 'd1'))).toBe(false);
  });

  test('a valid key still writes, folders included', async () => {
    const { root, helper } = buildStorage();

    await helper.writeStream({
      bucket: { name: 'images' },
      object: { key: 'a/b/file.txt' },
      source: body(),
    });

    expect(existsSync(join(root, 'images', 'a', 'b', 'file.txt'))).toBe(true);
  });
});

describe('DiskHelper - a key names one file on disk', () => {
  const statusOf = async (opts: { task: Promise<unknown> }): Promise<number | undefined> => {
    try {
      await opts.task;

      return undefined;
    } catch (error) {
      return ApplicationError.isApplicationError(error) ? error.statusCode : undefined;
    }
  };

  test('a key ending with a slash is a 400 and writes nothing', async () => {
    const { root, helper } = buildStorage();

    const status = await statusOf({
      task: helper.writeStream({
        bucket: { name: 'images' },
        object: { key: 'a/b.txt/' },
        source: new Blob(['payload']),
      }),
    });

    expect(status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(existsSync(join(root, 'images', 'a'))).toBe(false);
  });

  const bucket = { name: 'images' };
  const overLimit = `${'é'.repeat(126)}.txt`;
  const object = { key: `docs/${overLimit}` };
  const operations: Array<[string, (helper: DiskHelper) => Promise<unknown>]> = [
    [
      'writeStream',
      (helper) => {
        return helper.writeStream({ bucket, object, source: new Blob(['x']) });
      },
    ],
    [
      'getStat',
      (helper) => {
        return helper.getStat({ bucket, object });
      },
    ],
    [
      'removeObject',
      (helper) => {
        return helper.removeObject({ bucket, object });
      },
    ],
    [
      'upload',
      (helper) => {
        return helper.upload({
          bucket,
          files: [
            { originalName: overLimit, mimetype: 'text/plain', buffer: Buffer.from('x'), size: 1 },
          ],
        });
      },
    ],
  ];

  test.each(operations)('a name over 255 bytes is a 400 from %s', async (_operation, run) => {
    const { helper } = buildStorage();

    const status = await statusOf({ task: run(helper) });

    expect(status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
  });

  test('a multi-byte name of exactly 255 bytes is written', async () => {
    const { root, helper } = buildStorage();
    const name = `${'é'.repeat(125)}a.txt`;

    await helper.writeStream({
      bucket: { name: 'images' },
      object: { key: `docs/${name}` },
      source: new Blob(['payload']),
    });

    expect(existsSync(join(root, 'images', 'docs', name))).toBe(true);
  });
});
