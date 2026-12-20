import { service } from '@venizia/ignis';
import { BaseTestService } from '../base-test.service';
import { EdgeCases } from './edge.cases';
import { IntegrityCases } from './integrity.cases';
import { MultiPathCases } from './multi-path.cases';
import { PathsCases } from './paths.cases';

// ----------------------------------------------------------------
// JSON Update Test Service - Tests nested JSON/JSONB field updates
// Uses ConfigurationRepository which has the jValue JSONB column
// ----------------------------------------------------------------
@service()
export class JSONUpdateTestService extends BaseTestService {
  // ----------------------------------------------------------------
  async run(): Promise<void> {
    const context = this.caseContext();
    const pathsCases = new PathsCases(context);
    const multiPathCases = new MultiPathCases(context);
    const integrityCases = new IntegrityCases(context);
    const edgeCases = new EdgeCases(context);

    this.logSection('[JSONUpdateTestService] Starting JSON path update test cases');

    // Baseline tests (normal column updates)
    await pathsCases.case1UpdateByIdNormalColumns();

    // Simple JSON path updates
    await pathsCases.case2UpdateByIdSimpleJSONPath();
    await pathsCases.case3UpdateByIdNestedJSONPath();
    await pathsCases.case4UpdateByIdArrayIndexPath();

    // Multiple paths
    await multiPathCases.case5UpdateByIdMultiplePathsSameColumn();
    await multiPathCases.case6UpdateByIdMultiplePaths();
    await multiPathCases.case7UpdateByIdMixedRegularAndJSONPaths();

    // Value types
    await integrityCases.case8JSONPathDifferentValueTypes();

    // Sibling preservation
    await integrityCases.case9SiblingFieldsNotAffected();

    // Missing intermediate keys
    await integrityCases.case10CreatesMissingIntermediateKeys();

    // updateBy with JSON paths
    await integrityCases.case11UpdateByWithJSONPaths();

    // Error handling
    await edgeCases.case12ErrorNonExistentColumn();
    await edgeCases.case13ErrorNonJSONColumn();
    await edgeCases.case14ErrorInvalidPathComponent();

    // Security tests
    await edgeCases.case15SecuritySQLInjectionInPath();
    await edgeCases.case16SecuritySQLInjectionInValue();

    this.logSection('[JSONUpdateTestService] All JSON path update test cases completed');
  }
}
