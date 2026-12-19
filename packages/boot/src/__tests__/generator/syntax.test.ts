import { SourceSyntax } from '#src/generator/syntax';
import { IgnisArtifactsPlugin } from '#src/bun/plugin';
import { describe, expect, test } from 'bun:test';

const BOM = String.fromCodePoint(0xfeff);

describe('SourceSyntax offsets', () => {
  test('pinClassNames opens the class body at the right place after a byte order mark and non-ASCII text', () => {
    const source = `${BOM}// é€ comment\r\n@service()\r\nexport class A { m() {} }\r\n`;
    const pinned = IgnisArtifactsPlugin.pinClassNames({
      filePath: 'a.ts',
      source,
      classNames: new Set(['A']),
    });

    expect(pinned).toContain(
      'export class A { static { Object.defineProperty(this, \'name\', { value: "A" }); } m() {} }',
    );
    expect(pinned.startsWith(BOM)).toBe(true);
  });

  test('decoratedClasses finds a class decorated before export, after export and by default export, and skips a class expression', () => {
    const source = [
      '@service() export default class D {}',
      '@repository() export class E {}',
      'export @component() class F {}',
      'const x = (class G {});',
      'function h() { @service() class H {} return H; }',
    ].join('\n');

    expect(IgnisArtifactsPlugin.decoratedClasses({ filePath: 'a.ts', source }).sort()).toEqual([
      'D',
      'E',
      'F',
      'H',
    ]);
  });

  test('the arguments of a call with none begin right after its opening parenthesis', () => {
    const text = 'call( )';

    expect(SourceSyntax.argumentsStart({ text, callEnd: text.length })).toBe(5);
    expect(SourceSyntax.argumentsStart({ text: 'call()', callEnd: 6 })).toBe(5);
  });

  test('a private member that looks like ArtifactGroup.define is left alone', () => {
    const source =
      'class ArtifactGroup { static #define(x: number) { return x; } static f() { return ArtifactGroup.#define(1); } }\n';

    expect(IgnisArtifactsPlugin.rewriteGroups({ filePath: 'a.ts', source })).toBe(source);
  });

  test('lineOf counts a line the way an editor does', () => {
    const text = 'a\r\nb\nc\rd';

    expect(SourceSyntax.lineOf({ text, offset: text.length })).toBe(4);
  });
});
