import { ConfigurationRepository } from '#src/repositories/configuration.repository';
import { Authentication, controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';

const BASE_PATH = '/configurations';

/** Generates the CRUD routes; every one of them demands a valid JWT. */
const BaseCRUDController = CRUDControllerFactory.build({
  repository: ConfigurationRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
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
export class ConfigurationController extends BaseCRUDController {}
