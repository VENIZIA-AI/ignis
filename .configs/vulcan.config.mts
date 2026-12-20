import type { VulcanConfigType } from '@venizia/vulcan';
import { agent, board, check, common, knowledge, project } from './vulcan/index.mts';

export default { project, agent, board, knowledge, check, common } satisfies VulcanConfigType;
