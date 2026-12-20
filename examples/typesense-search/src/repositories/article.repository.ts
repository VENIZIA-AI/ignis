import { SearchDataSource } from '#src/datasources/search.datasource';
import { ArticleDocument, type TArticleDocument } from '#src/models/article.model';
import { repository } from '@venizia/ignis';
import { DefaultSearchRepository } from '@venizia/ignis-connectors/typesense';

@repository({ model: ArticleDocument, dataSource: SearchDataSource })
export class ArticleRepository extends DefaultSearchRepository<TArticleDocument> {}
