import { describe, expect, test } from 'bun:test';
import { MeilisearchCollectionCompiler } from '#src/search/meilisearch/compiler/index';
import { SearchCollectionFactory, field } from '#src/search/core/models/index';

describe('MeilisearchCollectionCompiler.compile - nullable', () => {
  test('a nullable field changes nothing in the plan', () => {
    const plain = SearchCollectionFactory.define({
      name: 'notes',
      fields: [field.string('note', { optional: true, filterable: true })],
    });
    const nullable = SearchCollectionFactory.define({
      name: 'notes',
      fields: [field.string('note', { optional: true, nullable: true, filterable: true })],
    });

    expect(MeilisearchCollectionCompiler.compile({ definition: nullable })).toEqual(
      MeilisearchCollectionCompiler.compile({ definition: plain }),
    );
  });
});

describe('MeilisearchCollectionCompiler.compile', () => {
  test('searchable/filterable/sortable flags become index settings', () => {
    const definition = SearchCollectionFactory.define({
      name: 'articles',
      fields: [
        field.id(),
        field.string('title', { searchable: true }),
        field.string('body', { searchable: true }),
        field.number('score', { filterable: true, sortable: true }),
      ],
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });

    expect(plan.uid).toBe('articles');
    expect(plan.primaryKey).toBe('id');
    expect(plan.settings['searchableAttributes']).toEqual(['title', 'body']);
    expect(plan.settings['filterableAttributes']).toEqual(['score']);
    expect(plan.settings['sortableAttributes']).toEqual(['score']);
  });

  test('no searchable field leaves searchableAttributes at the engine default', () => {
    const definition = SearchCollectionFactory.define({
      name: 'raw',
      fields: [field.id(), field.string('title')],
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });

    // An empty array would disable search entirely; `['*']` is Meilisearch's own default.
    expect(plan.settings['searchableAttributes']).toEqual(['*']);
  });

  test('synonyms compile to a flat dictionary; root makes it one-way', () => {
    const definition = SearchCollectionFactory.define({
      name: 'products',
      fields: [field.id()],
      synonyms: [
        { id: 'jacket', synonyms: ['jacket', 'coat'] },
        { id: 'laptop', root: 'laptop', synonyms: ['notebook'] },
      ],
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });

    expect(plan.settings['synonyms']).toEqual({
      jacket: ['coat'],
      coat: ['jacket'],
      laptop: ['notebook'],
    });
  });

  test('a client-provided vector field becomes a userProvided embedder', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [field.id(), field.vector('embedding', { dimensions: 384 })],
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });

    expect(plan.settings['embedders']).toEqual({
      embedding: { source: 'userProvided', dimensions: 384 },
    });
  });

  test('an auto-embed vector field becomes a documentTemplate embedder', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [
        field.id(),
        field.string('title'),
        field.string('body'),
        field.vector('embedding', {
          embed: {
            from: ['title', 'body'],
            model: { name: 'openai/text-embedding-3-small', apiKey: 'k' },
          },
        }),
      ],
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });

    expect(plan.settings['embedders']).toEqual({
      embedding: {
        source: 'openAi',
        model: 'text-embedding-3-small',
        apiKey: 'k',
        documentTemplate: '{{doc.title}} {{doc.body}}',
      },
    });
  });

  test('an unknown embed provider throws', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [
        field.id(),
        field.vector('embedding', { embed: { from: ['title'], model: { name: 'ts/all-MiniLM' } } }),
      ],
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).toThrow(/embed provider/);
  });

  test('a geopoint field not named _geo throws', () => {
    const definition = SearchCollectionFactory.define({
      name: 'places',
      fields: [field.id(), field.geopoint('location')],
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).toThrow(/_geo/);
  });

  test('a second geopoint field throws', () => {
    const definition = SearchCollectionFactory.define({
      name: 'places',
      fields: [field.id(), field.geopoint('_geo'), field.geopoint('other')],
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).toThrow(/exactly one geo field/);
  });

  test('a geopoint named _geo compiles', () => {
    const definition = SearchCollectionFactory.define({
      name: 'places',
      fields: [field.id(), field.geopoint('_geo', { filterable: true })],
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).not.toThrow();
  });

  test('a non-cosine vector distance throws', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [field.id(), field.vector('embedding', { dimensions: 8, distance: 'l2' })],
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).toThrow(/cosine/);
  });

  test('a defaultSort field that is not sortable throws', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [field.id(), field.number('score')],
      defaultSort: 'score',
    });

    expect(() => {
      return MeilisearchCollectionCompiler.compile({ definition });
    }).toThrow(/sortable/);
  });

  test('a sortable defaultSort field compiles', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [field.id(), field.number('score', { sortable: true })],
      defaultSort: 'score',
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });
    expect(plan.settings['sortableAttributes']).toEqual(['score']);
  });

  test('engineOverrides.meilisearch merges last onto settings', () => {
    const definition = SearchCollectionFactory.define({
      name: 'documents',
      fields: [field.id()],
      engineOverrides: { meilisearch: { rankingRules: ['words', 'typo'] } },
    });

    const plan = MeilisearchCollectionCompiler.compile({ definition });
    expect(plan.settings['rankingRules']).toEqual(['words', 'typo']);
  });
});
