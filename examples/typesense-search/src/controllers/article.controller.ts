import { ArticleRepository } from '#src/repositories/article.repository';
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';

const BASE_PATH = '/articles';

/** Generates GET /count, GET /, GET /find-one, GET /:id, POST /, PATCH /:id, PATCH /, DELETE /:id, DELETE /. */
const BaseCRUDController = CRUDControllerFactory.build({
  repository: ArticleRepository,
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    updateById: true,
    updateBy: true,
    deleteById: true,
    deleteBy: true,
  },
});

@controller({ path: BASE_PATH })
export class ArticleController extends BaseCRUDController {}
