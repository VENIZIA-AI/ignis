import { describe, expect, test } from 'bun:test';
import {
  MailTemplateFormats,
  type TMailTemplateFormat,
  type TMailTemplateMissing,
} from '#src/components/mail/common/index';
import { TemplateEngineService } from '#src/components/mail/services/index';

const render = (opts: {
  template: string;
  data: Record<string, unknown>;
  format?: TMailTemplateFormat;
  missing?: TMailTemplateMissing;
}) => {
  return new TemplateEngineService().renderSimpleTemplate(opts.template, opts.data, opts);
};

describe('TemplateEngineService - escaping', () => {
  test('{{key}} is HTML-escaped by default', () => {
    expect(render({ template: '{{name}}', data: { name: '<script>"&\'' } })).toBe(
      '&lt;script&gt;&quot;&amp;&#x27;',
    );
  });

  test('{{{key}}} inserts the value as it is', () => {
    expect(render({ template: '{{{html}}}', data: { html: '<b>x</b>' } })).toBe('<b>x</b>');
  });

  test('the TEXT format inserts {{key}} as it is', () => {
    expect(
      render({ template: '{{name}}', data: { name: 'a & b' }, format: MailTemplateFormats.TEXT }),
    ).toBe('a & b');
  });

  test("a missing key renders nothing by default, and stays as written with missing: 'keep'", () => {
    expect(render({ template: '{{a}} {{{b}}}', data: {} })).toBe(' ');
    expect(render({ template: '{{a}} {{{b}}}', data: {}, missing: 'keep' })).toBe('{{a}} {{{b}}}');
  });

  test('numbers and nested own properties render', () => {
    expect(render({ template: '{{user.age}}', data: { user: { age: 7 } } })).toBe('7');
  });
});

describe('TemplateEngineService - own properties only', () => {
  test.each(['constructor', '__proto__', 'toString', 'a.constructor', 'a.__proto__.x'])(
    '{{%s}} does not reach the prototype chain',
    (key) => {
      expect(render({ template: `{{${key}}}`, data: { a: {} } })).toBe('');
      expect(render({ template: `{{${key}}}`, data: { a: {} }, missing: 'keep' })).toBe(
        `{{${key}}}`,
      );
    },
  );
});

describe('TemplateEngineService - validation reads the same placeholders', () => {
  test('both forms count, once each', () => {
    const engine = new TemplateEngineService();
    const result = engine.validateTemplateData({
      template: '{{a}} {{{b}}} {{ a }} {{c.d}}',
      data: { a: 1, c: {} },
    });

    expect(result.allKeys).toEqual(['a', 'b', 'c.d']);
    expect(result.missingKeys).toEqual(['b', 'c.d']);
    expect(result.isValid).toBe(false);
  });

  test('requireValidate refuses a missing key in the triple form too', () => {
    const engine = new TemplateEngineService();

    expect(() => {
      return engine.renderSimpleTemplate('{{{b}}}', {}, { requireValidate: true });
    }).toThrow(/Missing template data for keys: b/);
  });
});
