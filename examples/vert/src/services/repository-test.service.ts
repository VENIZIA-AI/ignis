import {
  type BaseApplication,
  BaseService,
  BindingKey,
  BindingNamespaces,
  CoreBindings,
  inject,
  service,
} from '@venizia/ignis';
import {
  AdvancedFilterQueryTestService,
  ArrayOperatorTestService,
  type BaseTestService,
  ComprehensiveOperatorTestService,
  CRUDTestService,
  DefaultFilterTestService,
  FieldSelectionTestService,
  HiddenPropertiesTestService,
  InclusionTestService,
  JSONFilterTestService,
  JSONOrderByTestService,
  JSONUpdateTestService,
  RowLockingTestService,
  TransactionTestService,
  UserAuditTestService,
} from './tests';

/**
 * Runs every repository suite against the live database, in order. Each case logs PASSED or FAILED;
 * `src/services/tests/TEST_CASES.md` lists them. The application runs this at boot when
 * `APP_ENV_RUN_REPOSITORY_TESTS=true`.
 */
@service()
export class RepositoryTestService extends BaseService {
  static readonly SUITES = [
    CRUDTestService,
    TransactionTestService,
    JSONOrderByTestService,
    JSONFilterTestService,
    ArrayOperatorTestService,
    FieldSelectionTestService,
    InclusionTestService,
    HiddenPropertiesTestService,
    ComprehensiveOperatorTestService,
    AdvancedFilterQueryTestService,
    DefaultFilterTestService,
    UserAuditTestService,
    JSONUpdateTestService,
    RowLockingTestService,
  ];

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private readonly application: BaseApplication,
  ) {
    super({ scope: RepositoryTestService.name });
  }

  async runAllTests(): Promise<void> {
    for (const suite of RepositoryTestService.SUITES) {
      const instance = this.application.get({
        key: BindingKey.build<BaseTestService>({
          namespace: BindingNamespaces.SERVICE,
          key: suite.name,
        }),
      });
      await instance.run();
    }
  }
}
