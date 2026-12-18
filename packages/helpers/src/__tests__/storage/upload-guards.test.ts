import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { type IUploadFile } from '#src/modules/storage/common/index';
import { DiskHelper } from '#src/modules/storage/disk/index';

/** Runs the upload and returns the thrown message - "" when it did NOT throw, which fails the match. */
const captureError = async (opts: { task: Promise<unknown> }): Promise<string> => {
  try {
    await opts.task;

    return '';
  } catch (error) {
    return (error as Error).message;
  }
};

const buildFile = (opts?: Partial<IUploadFile>): IUploadFile => {
  return {
    originalName: 'Hello World.png',
    mimetype: 'image/png',
    buffer: Buffer.from('content'),
    size: 7,
    encoding: '7bit',
    ...opts,
  };
};

describe('BaseStorageHelper.upload - the two guards on the shared path', () => {
  let helper: DiskHelper;
  let writtenPaths: Array<string>;
  let spies: Array<{ mockRestore: () => void }>;

  beforeEach(() => {
    writtenPaths = [];
    spies = [];

    const existsSyncSpy = spyOn(fs, 'existsSync').mockReturnValue(true);
    helper = new DiskHelper({ basePath: '/virtual-storage' });
    existsSyncSpy.mockRestore();

    spies.push(
      spyOn(fsp, 'access').mockImplementation(async () => {
        return undefined;
      }),
      spyOn(fsp, 'stat').mockResolvedValue(
        Object.assign(fs.statSync('.'), {
          isDirectory: () => {
            return true;
          },
        }),
      ),
      spyOn(fsp, 'mkdir').mockImplementation(async () => {
        return undefined;
      }),
      spyOn(fsp, 'realpath').mockImplementation((async (target: string) => {
        return target;
      }) as never),
      spyOn(fsp, 'writeFile').mockImplementation(async (objectPath) => {
        writtenPaths.push(String(objectPath));
      }),
    );
  });

  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test('a ZERO-BYTE file uploads - an empty file is legal, not an invalid size', async () => {
    const results = await helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ size: 0, buffer: Buffer.alloc(0) })],
    });

    expect(results).toHaveLength(1);
    expect(writtenPaths).toHaveLength(1);
  });

  test('a MISSING size is still rejected', async () => {
    const task = helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ size: undefined })],
    });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid file size/);
    expect(writtenPaths).toHaveLength(0);
  });

  test('a NEGATIVE size is still rejected', async () => {
    const task = helper.upload({ bucket: { name: 'assets' }, files: [buildFile({ size: -1 })] });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid file size/);
  });

  test('a normalizeNameFn escaping the bucket is rejected before anything is written', async () => {
    // The original name passes validation; the traversal is injected by the caller's own normalizer, whose output is what DiskHelper joins under the bucket root.
    const task = helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile()],
      normalizeNameFn: () => {
        return '../../../etc/cron.d/pwn';
      },
    });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid normalized object name/);
    expect(writtenPaths).toHaveLength(0);
  });

  test('a configured maxFolderDepth is HONOURED - not silently replaced by the hard default of 2', async () => {
    // Regression: the helper re-validated folderPath against its own hardcoded default of 2 even when the app configured maxFolderDepth higher, so depth-4 requests spooled the whole body to disk before failing.
    const results = await helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ folderPath: 'a/b/c/d' })],
      maxFolderDepth: 4,
    });

    expect(results).toHaveLength(1);
    expect(writtenPaths[0]).toContain('a/b/c/d');
  });

  test('a folderPath DEEPER than the configured maxFolderDepth is still rejected', async () => {
    const task = helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ folderPath: 'a/b/c/d/e' })],
      maxFolderDepth: 4,
    });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid folder path/);
    expect(writtenPaths).toHaveLength(0);
  });

  test('maxKeyDepth lets a scope the naming adds sit on top of the caller folders', async () => {
    const results = await helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ folderPath: 'x/y' })],
      maxFolderDepth: 2,
      maxKeyDepth: 4,
      normalizeNameFn: ({ file }) => {
        return `a/b/${file.folderPath}/${file.originalName}`;
      },
    });

    expect(results).toHaveLength(1);
  });

  test('a folderPath over maxFolderDepth keeps its code even when maxKeyDepth is wider', async () => {
    const task = helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ folderPath: 'x/y/z' })],
      maxFolderDepth: 2,
      maxKeyDepth: 4,
      normalizeNameFn: ({ file }) => {
        return `a/b/${file.folderPath}/${file.originalName}`;
      },
    });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid folder path \| depth: 3 \| max: 2/);
    expect(writtenPaths).toHaveLength(0);
  });

  test('with no maxFolderDepth the default still applies', async () => {
    const task = helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile({ folderPath: 'a/b/c' })],
    });

    const result = await captureError({ task });
    expect(result).toMatch(/Invalid folder path/);
  });

  test('a well-formed normalizeNameFn output still writes', async () => {
    const results = await helper.upload({
      bucket: { name: 'assets' },
      files: [buildFile()],
      normalizeNameFn: () => {
        return 'tenant-7/avatar.png';
      },
    });

    expect(results).toHaveLength(1);
    expect(writtenPaths[0]).toContain('tenant-7/avatar.png');
  });
});
