// Must precede the controllers/factory import below: avoids a circular-import TDZ error (BaseRESTController not yet defined when health-check's controller extends it).
import '@venizia/ignis-kernel';

import { describe, expect, test } from 'bun:test';

import {
  controller,
  CRUDControllerFactory,
  CRUDRoutes,
  model,
  repository,
} from '@venizia/ignis-kernel';
import type { TRepositoryDataObject, TRepositoryPersistObject } from '@venizia/ignis-kernel';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { DefaultCRUDRepository } from '#src/relational/postgres/repositories/index';
import { BaseSearchEntity, SearchCollectionFactory, field } from '#src/search/core/models/index';
import { SearchControllerFactory } from '#src/search/core/controllers/factory';
import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import { FakeSearchDataSource } from '../search/repositories/fake-search-connector.ts';

type TEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** Fails to compile unless `Condition` is `true`. */
const assertType = <Condition extends true>(): Condition | undefined => {
  return undefined;
};

class RowTypesDataSource extends FakeSearchDataSource {}

type TArticle = { id: string; headline: string; views: number };

@model({ type: 'entity' })
class RowTypesArticle extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'row-types-articles',
    fields: [field.string('headline', { searchable: true }), field.number('views')],
  });
}

@repository({ model: RowTypesArticle, dataSource: RowTypesDataSource })
class RowTypesArticleRepository extends DefaultSearchRepository<TArticle> {}

const noteTable = pgTable('row_types_note', {
  id: integer('id').primaryKey(),
  body: text('body').notNull(),
});

@model({ type: 'entity' })
class RowTypesNote extends BasePostgresEntity<typeof noteTable> {
  static override schema = noteTable;
}

@repository({ model: RowTypesNote, dataSource: 'RowTypesPostgres' })
class RowTypesNoteRepository extends DefaultCRUDRepository<typeof noteTable> {}

describe('a search-backed CRUD controller keeps the document type of its repository', () => {
  test('TRepositoryDataObject is the document, not object', () => {
    expect(
      assertType<TEqual<TRepositoryDataObject<RowTypesArticleRepository>, TArticle>>(),
    ).toBeUndefined();
    expect(
      assertType<TEqual<TRepositoryPersistObject<RowTypesArticleRepository>, TArticle>>(),
    ).toBeUndefined();

    // @ts-expect-error control: the document is not `object`
    assertType<TEqual<TRepositoryDataObject<RowTypesArticleRepository>, object>>();

    const unknownKey: TRepositoryDataObject<RowTypesArticleRepository> = {
      id: '1',
      headline: 'a',
      views: 1,
      // @ts-expect-error a key the document does not have
      anything: 1,
    };

    expect(unknownKey).toBeDefined();
  });

  test('this.repository and its payloads are typed with the document', () => {
    const CRUDController = CRUDControllerFactory.build({
      repository: RowTypesArticleRepository,
      routes: { ...CRUDRoutes.READ, create: true },
    });

    @controller({ path: '/articles' })
    class ArticleController extends CRUDController {
      byHeadline(): Promise<unknown> {
        return this.repository.findOne({ filter: { where: { headline: 'a' } } });
      }

      byTitle = () => {
        // @ts-expect-error `title` is not a key of the document
        return this.repository.findOne({ filter: { where: { title: 'a' } } });
      };

      wrongViews = () => {
        // @ts-expect-error `views` is a number
        return this.repository.create({ data: { id: '1', headline: 'a', views: 'many' } });
      };
    }

    expect(ArticleController).toBeDefined();
  });
});

describe('a relational CRUD controller keeps the table row type of its repository', () => {
  test('TRepositoryDataObject is the row of the table', () => {
    type TNoteRow = { id: number; body: string };

    expect(
      assertType<TEqual<TRepositoryDataObject<RowTypesNoteRepository>, TNoteRow>>(),
    ).toBeUndefined();

    // @ts-expect-error control: the row is not `object`
    assertType<TEqual<TRepositoryDataObject<RowTypesNoteRepository>, object>>();
  });

  test('this.repository and its payloads are typed with the table', () => {
    const CRUDController = CRUDControllerFactory.build({
      repository: RowTypesNoteRepository,
      routes: { ...CRUDRoutes.READ, create: true },
    });

    @controller({ path: '/notes' })
    class NoteController extends CRUDController {
      byBody = () => {
        return this.repository.findOne({ filter: { where: { body: 'a' } } });
      };

      byTitle = () => {
        // @ts-expect-error `title` is not a column of the table
        return this.repository.findOne({ filter: { where: { title: 'a' } } });
      };

      wrongBody = () => {
        // @ts-expect-error `body` is a string
        return this.repository.create({ data: { id: 1, body: 2 } });
      };
    }

    expect(NoteController).toBeDefined();
  });
});

describe('a search controller keeps the document type of its repository', () => {
  test('this.repository is typed with the document, and another repository is refused', () => {
    const SearchController = SearchControllerFactory.build({
      repository: RowTypesArticleRepository,
      routes: { search: { use: true } },
      authenticate: { skip: true },
    });

    @controller({ path: '/search-articles' })
    class ArticleSearchController extends SearchController {}

    type TControllerDocument = NonNullable<
      InstanceType<typeof ArticleSearchController>['repository']['$inferData']
    >;

    expect(assertType<TEqual<TControllerDocument, TArticle>>()).toBeUndefined();

    // @ts-expect-error a relational repository is not a repository of articles
    const refused = new ArticleSearchController(new RowTypesNoteRepository());

    expect(ArticleSearchController).toBeDefined();
    expect(refused).toBeDefined();
  });
});
