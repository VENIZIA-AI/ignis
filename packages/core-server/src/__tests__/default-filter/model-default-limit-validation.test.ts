import { describe, test, expect } from 'bun:test';
import { model } from '#src/metadata/index';
import { type IModelSettings } from '@venizia/ignis-kernel';

/** `@model({ settings: { query: { limit } } })` validates at decoration (boot) time: a provided default or ceiling MUST be a positive integer, failing fast before the query path ever runs. */
describe('@model - query.limit validation', () => {
  let made = 0;

  const decorate = (settings: IModelSettings) => {
    return () => {
      @model({ type: 'entity', settings, name: `LimitProbe${made++}` })
      class M {}

      return M;
    };
  };

  test('accepts a positive integer', () => {
    expect(decorate({ query: { limit: { default: 50 } } })).not.toThrow();
  });

  test('accepts an omitted limit', () => {
    expect(decorate({})).not.toThrow();
  });

  test.each([
    ['zero', 0],
    ['a negative value', -5],
    ['a non-integer', 10.5],
    ['NaN', Number.NaN],
  ])('rejects %s for the default', (_name, value) => {
    expect(decorate({ query: { limit: { default: value } } })).toThrow(
      /Invalid 'query.limit.default'/,
    );
  });

  test.each([
    ['zero', 0],
    ['a negative value', -1],
    ['a non-integer', 2.5],
  ])('rejects %s for the ceiling', (_name, value) => {
    expect(decorate({ query: { limit: { max: value } } })).toThrow(/Invalid 'query.limit.max'/);
  });
});
