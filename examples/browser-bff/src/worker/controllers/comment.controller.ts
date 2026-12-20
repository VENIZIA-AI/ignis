import { CommentRepository } from '#src/repositories/comment.repository';
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis-kernel';

const BASE_PATH = '/comments';

/** Generates GET /count, GET /, GET /find-one, GET /:id, POST /, PATCH /:id, PATCH /, DELETE /:id, DELETE /. */
const BaseCRUDController = CRUDControllerFactory.build({
  repository: CommentRepository,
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
export class CommentController extends BaseCRUDController {}
