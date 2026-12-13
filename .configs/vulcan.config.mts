import type { VulcanConfigType } from '@venizia/vulcan';
import { project, agent, board, knowledge, check, common } from './vulcan/index.mts';

export default { project, agent, board, knowledge, check, common } satisfies VulcanConfigType;
