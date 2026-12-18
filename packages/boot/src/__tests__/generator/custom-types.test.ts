import { AutoArtifactsLoader } from '#src/bun/auto-loader';
import { ArtifactStereotypes } from '#src/generator/common/index';
import { ArtifactIndexEmitter } from '#src/generator/emitter';
import { ArtifactScanner } from '#src/generator/scanner';
import { describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd(), 'src', '__tests__', 'fixtures', 'custom', 'src');

const PLAIN = resolve(process.cwd(), 'src', '__tests__', 'fixtures', 'artifacts');

describe('ArtifactScanner - decorators an application defined', () => {
  const scan = () => {
    return ArtifactScanner.getInstance()
      .scan({ root: ROOT })
      .map((artifact) => {
        return `${artifact.type}:${artifact.className}`;
      });
  };

  test('finds a class by the type of the ArtifactTypes.define its decorator comes from', () => {
    expect(scan()).toEqual([
      'emitter:MailEmitter',
      'emitter:OrderEmitter',
      'local:LocalThing',
      'via-alias:AliasEmitter',
    ]);
  });

  test('follows an import, a renaming re-export and a definition in the class file itself', () => {
    const found = scan();

    expect(found).toContain('emitter:OrderEmitter');
    expect(found).toContain('emitter:MailEmitter');
    expect(found).toContain('local:LocalThing');
  });

  test('a decorator that is not a define, or whose type is not a string literal, marks nothing', () => {
    const names = scan().map((entry) => {
      return entry.split(':')[1];
    });

    expect(names).not.toContain('PlainDecorated');
    expect(names).not.toContain('DynamicDecorated');
  });

  test('an alias of ArtifactTypes imported from the kernel is resolved', () => {
    expect(scan()).toContain('via-alias:AliasEmitter');
  });

  test('a third-party decorator declared in a .d.ts is not mistaken for a define', () => {
    const { skipped } = ArtifactScanner.getInstance().scanWithReport({ root: ROOT });

    expect(
      skipped.map((entry) => {
        return entry.className;
      }),
    ).not.toContain('ThirdPartyThing');
  });

  test('a define the scanner cannot read is reported, never dropped in silence', () => {
    const { artifacts, skipped } = ArtifactScanner.getInstance().scanWithReport({ root: ROOT });
    const unreadable = skipped
      .filter((entry) => {
        return entry.reason === 'unreadable-type';
      })
      .map((entry) => {
        return entry.className;
      })
      .sort();

    expect(unreadable).toEqual(['BarrelThing', 'BuiltThing', 'DynamicDecorated', 'NamespaceThing']);
    expect(
      artifacts.map((artifact) => {
        return artifact.className;
      }),
    ).not.toContain('DynamicDecorated');
  });

  test('an abstract class is skipped, as a built-in one is', () => {
    const { skipped } = ArtifactScanner.getInstance().scanWithReport({ root: ROOT });

    expect(
      skipped.map((entry) => {
        return `${entry.className}:${entry.reason}`;
      }),
    ).toContain('AbstractEmitter:abstract');
  });

  test('the built-in stereotypes still scan as before in a tree with no define', () => {
    const types = ArtifactScanner.getInstance()
      .scan({ root: PLAIN })
      .map((artifact) => {
        return artifact.type;
      });

    expect(
      types.some((type) => {
        return ArtifactStereotypes.isBuiltIn({ type });
      }),
    ).toBe(true);
    expect(
      types.every((type) => {
        return ArtifactStereotypes.isBuiltIn({ type });
      }),
    ).toBe(true);
  });
});

describe('ArtifactIndexEmitter - custom types', () => {
  const artifacts = ArtifactScanner.getInstance().scan({ root: ROOT });
  const outFile = join(ROOT, 'generated', 'artifacts.ts');

  test('writes a custom field after the built-in ones, one list per type', () => {
    const content = ArtifactIndexEmitter.render({
      artifacts,
      outFile,
      exportName: 'GeneratedArtifacts',
      command: { root: 'src', out: 'src/generated/artifacts.ts' },
    });

    expect(content).toContain(
      [
        '  controllers: [],',
        '  custom: {',
        '    emitter: [MailEmitter, OrderEmitter],',
        '    local: [LocalThing],',
        "    'via-alias': [AliasEmitter],",
        '  },',
        '};',
      ].join('\n'),
    );
  });

  test('writes no custom field when no type was defined', () => {
    const content = ArtifactIndexEmitter.render({
      artifacts: ArtifactScanner.getInstance().scan({ root: PLAIN }),
      outFile: join(PLAIN, 'generated', 'artifacts.ts'),
      exportName: 'GeneratedArtifacts',
      command: { root: 'src', out: 'src/generated/artifacts.ts' },
    });

    expect(content).not.toContain('custom');
  });
});

describe('the loaders - custom types', () => {
  test('importIndex lists the classes of a custom type under custom, in class-name order', async () => {
    const filePath = join(ROOT, 'plain', 'things.ts');
    const index = await AutoArtifactsLoader.importIndex({
      artifacts: [
        { type: 'emitter', className: 'PlainThing', filePath },
        { type: 'emitter', className: 'OtherThing', filePath },
      ],
    });

    expect(
      index.custom?.emitter?.map((target) => {
        return target.name;
      }),
    ).toEqual(['OtherThing', 'PlainThing']);
    expect(index.services).toBeUndefined();
  });

  test('importIndex writes no custom field when no type was defined', async () => {
    const index = await AutoArtifactsLoader.importIndex({ artifacts: [] });

    expect(index.custom).toBeUndefined();
  });
});
