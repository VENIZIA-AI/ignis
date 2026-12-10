import type { VulcanConfig } from '@venizia/vulcan';

export const board = {
  events: { hooks: { use: true } },
} satisfies VulcanConfig.BoardType;
