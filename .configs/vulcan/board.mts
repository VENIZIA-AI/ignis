import type { VulcanConfig } from '@venizia/vulcan';

export const board = {
  events: {
    hooks: { use: true },
    // Ships this project's events to the forge board; where that is, and the switch, are in .agents/local/profile.json.
    transports: [{ name: 'forge', type: 'parent', use: true }],
  },
} satisfies VulcanConfig.BoardType;
