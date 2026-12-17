import { Execution } from '../../modules/execution';
import { ExecutionModes } from '../../modules/execution/common/constants';
import { LoggerFactory } from '../../modules/logger/factory';
import { RetryUtility } from '../../utilities/retry.utility';

const logger = LoggerFactory.getLogger(['probe']);

/** What a browser host reads from the helpers: one traced run, one retried call, one logger. */
export const probe = () => {
  return RetryUtility.executeWithRetry({
    operation: 'probe',
    maxAttempts: 3,
    execution: () => {
      return Execution.run({
        mode: ExecutionModes.SCOPED,
        task: () => {
          logger.info('probe');
        },
      });
    },
  });
};
