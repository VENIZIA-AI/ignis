import { DataTypes, Parser, UUIDHelper } from '@venizia/ignis-helpers';
import { BaseTestCases } from '../base-test.cases';

// ----------------------------------------------------------------
// Update Cases - updateById and updateBy operations
// ----------------------------------------------------------------
export class UpdateCases extends BaseTestCases {
  // ----------------------------------------------------------------
  // CASE 6: UpdateById
  // ----------------------------------------------------------------
  async case6UpdateById(): Promise<void> {
    const repo = this.context.configurationRepository;
    this.context.logCase('[case6UpdateById] UpdateById');

    const code = `REPO_UPDATE_${UUIDHelper.getInstance().v4()}`;

    try {
      const created = await repo.create({
        data: { code, group: 'REPO_TEST', dataType: DataTypes.NUMBER, nValue: 100 },
      });

      const id = created.data.id;
      const updateResult = await repo.updateById({
        id,
        data: { nValue: 999, description: 'Updated' },
      });

      if (updateResult.count === 1 && updateResult.data?.nValue === 999) {
        this.context.logger.info(
          '[case6UpdateById] PASSED | Updated record | nValue: %d',
          updateResult.data.nValue,
        );
      } else {
        this.context.logger.error('[case6UpdateById] FAILED | Update result: %j', updateResult);
      }

      const verified = await repo.findById({ id });

      if (verified?.nValue === 999 && verified?.description === 'Updated') {
        this.context.logger.info('[case6UpdateById] PASSED | Update verified in database');
      } else {
        this.context.logger.error('[case6UpdateById] FAILED | Update not persisted: %j', verified);
      }

      await repo.deleteBy({ where: { code } });
    } catch (error) {
      this.context.logger.error('[case6UpdateById] FAILED | Error: %s', error);
    }
  }

  // ----------------------------------------------------------------
  // CASE 7: UpdateBy
  // ----------------------------------------------------------------
  async case7UpdateBy(): Promise<void> {
    const repo = this.context.configurationRepository;
    this.context.logCase('[case7UpdateBy] UpdateBy');

    const group = `REPO_UPDATEBY_${UUIDHelper.getInstance().v4()}`;

    try {
      await repo.createAll({
        data: [
          { code: `${group}_1`, group, dataType: DataTypes.NUMBER, nValue: 100 },
          { code: `${group}_2`, group, dataType: DataTypes.NUMBER, nValue: 200 },
          { code: `${group}_3`, group, dataType: DataTypes.NUMBER, nValue: 300 },
        ],
      });

      const updateResult = await repo.updateBy({
        where: { group },
        data: { nValue: 999 },
      });

      if (updateResult.count === 3) {
        this.context.logger.info(
          '[case7UpdateBy] PASSED | UpdateBy affected | count: %d',
          updateResult.count,
        );
      } else {
        this.context.logger.error(
          '[case7UpdateBy] FAILED | Expected 3 | got: %d',
          updateResult.count,
        );
      }

      const verified = await repo.find({ filter: { where: { group } } });
      const allUpdated = verified.every((r) => {
        return r.nValue === 999;
      });

      if (allUpdated) {
        this.context.logger.info('[case7UpdateBy] PASSED | All records updated to nValue=999');
      } else {
        this.context.logger.error(
          '[case7UpdateBy] FAILED | Not all records updated: %j',
          verified.map((r) => {
            return r.nValue;
          }),
        );
      }

      await repo.deleteBy({ where: { group } });
    } catch (error) {
      this.context.logger.error('[case7UpdateBy] FAILED | Error: %s', error);
    }
  }

  // ----------------------------------------------------------------
  // CASE 11: Update non-existent record
  // ----------------------------------------------------------------
  async case11UpdateNonExistentRecord(): Promise<void> {
    const repo = this.context.configurationRepository;
    this.context.logCase('[case11UpdateNonExistentRecord] UpdateById for non-existent ID');

    const fakeId = '00000000-0000-0000-0000-000000000000';

    try {
      const result = await repo.updateById({
        id: fakeId,
        data: { description: 'This should not update anything' },
      });

      if (result.count === 0) {
        this.context.logger.info(
          '[case11UpdateNonExistentRecord] PASSED | Non-existent ID returns count: 0',
        );
      } else {
        this.context.logger.error(
          '[case11UpdateNonExistentRecord] FAILED | Expected count 0 | got: %d',
          result.count,
        );
      }
    } catch (error) {
      // Some implementations might throw an error - that's also valid
      this.context.logger.info(
        '[case11UpdateNonExistentRecord] PASSED | Non-existent ID handled (threw error): %s',
        Parser.toError({ error }).message.substring(0, 50),
      );
    }
  }

  // ----------------------------------------------------------------
  // CASE 17: Update with partial data (only some fields)
  // ----------------------------------------------------------------
  async case17UpdateWithPartialData(): Promise<void> {
    const repo = this.context.configurationRepository;
    this.context.logCase('[case17UpdateWithPartialData] Update only specific fields');

    const code = `REPO_PARTIAL_${UUIDHelper.getInstance().v4()}`;

    try {
      // Create with all fields
      const created = await repo.create({
        data: {
          code,
          group: 'REPO_PARTIAL_TEST',
          dataType: DataTypes.NUMBER,
          nValue: 100,
          description: 'Original description',
        },
      });

      const id = created.data.id;

      // Update only one field
      await repo.updateById({
        id,
        data: { nValue: 999 },
      });

      // Verify only the updated field changed
      const updated = await repo.findById({ id });

      if (updated?.nValue === 999 && updated?.description === 'Original description') {
        this.context.logger.info(
          '[case17UpdateWithPartialData] PASSED | Only nValue updated | description preserved',
        );
      } else {
        this.context.logger.error(
          '[case17UpdateWithPartialData] FAILED | nValue: %d | description: %s',
          updated?.nValue,
          updated?.description,
        );
      }

      await repo.deleteBy({ where: { code } });
    } catch (error) {
      this.context.logger.error('[case17UpdateWithPartialData] FAILED | Error: %s', error);
    }
  }
}
