// Must precede the controllers/factory import below: avoids a circular-import TDZ error.
import '@venizia/ignis-kernel';

import { describe, expect, test } from 'bun:test';
import { model, repository } from '@venizia/ignis-kernel';
import { SearchControllerFactory } from '#src/search/core/controllers/factory';
import { SearchConfig } from '#src/search/core/controllers/settings';
import { BaseSearchEntity, field, SearchCollectionFactory } from '#src/search/core/models/index';
import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import { FakeSearchDataSource } from '../repositories/fake-search-connector.ts';

@model({ type: 'entity', name: 'settings_value_documents' })
class SettingsDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'settings_value_documents',
    fields: [field.string('title', { searchable: true })],
  });
}

class SettingsSource extends FakeSearchDataSource {}

@repository({ model: SettingsDocument, dataSource: SettingsSource })
class SettingsRepository extends DefaultSearchRepository {}

const catalog = { fields: new Map(), hidden: new Set<string>(), defaultQueryBy: [] };

const check = (opts: { settings: object; isFixed?: boolean; allowed?: string[] }) => {
  return () => {
    return SearchConfig.assert({
      settings: opts.settings,
      scope: 'settings',
      catalog,
      allowedTuning: new Set(opts.allowed),
      isFixed: opts.isFixed ?? true,
    });
  };
};

const build = (sortBy: string) => {
  return () => {
    return SearchControllerFactory.build({
      repository: SettingsRepository,
      routes: { search: { use: true } },
      authenticate: { skip: true },
      // @ts-expect-error: the repository declares no tuning type; the setting is read at run time
      query: { fixed: { tuning: { sortBy } } },
    });
  };
};

describe('an undefined tuning value in the settings is not given', () => {
  test('fixed and default settings are accepted', () => {
    expect(check({ settings: { tuning: { sortBy: undefined } } })).not.toThrow();
    expect(check({ settings: { tuning: { sortBy: undefined } }, isFixed: false })).not.toThrow();
    expect(
      check({ settings: { tuning: { numTypos: undefined } }, allowed: ['numTypos'] }),
    ).not.toThrow();
  });

  test('a given value is still checked', () => {
    expect(check({ settings: { tuning: { sortBy: null } } })).toThrow(
      'tuning.sortBy must be a string',
    );
    expect(check({ settings: { tuning: { numTypos: 1 } }, allowed: ['numTypos'] })).toThrow(
      'fixed and also in allow.tuning',
    );
  });

  test.each(['numTypos', 'num_typos'])(
    'a request value of undefined for %s keeps the server default',
    (name) => {
      const merged = SearchConfig.merge({
        input: { mode: 'keyword', query: 'x', engineParams: { [name]: undefined } },
        fixed: {},
        defaults: { tuning: { numTypos: 1 } },
        catalog,
      });

      expect(merged.serverTuning).toEqual({ numTypos: 1 });
    },
  );
});

describe('a blank fixed sort fails the build', () => {
  test.each(['', '   '])('%j', (sortBy) => {
    expect(build(sortBy)).toThrow('tuning.sortBy is blank');
  });
});
