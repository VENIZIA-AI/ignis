import type { VulcanConfig } from '@venizia/vulcan';

export const common = {
  // The wiki's accent family; vulcan sync writes the resolved tokens into the manifest, which config.mts reads.
  theme: { accent: '#af5f5f', accentDark: '#c98a8a', accentText: '#a15757' },
  remove: { 'knowledge.atlas.sources': ['ignis'] },
  // Not `.agents/tmp`: a browser's socket path below it passes the unix limit in a deep checkout.
  local: { tmp: 'tmp' },
} satisfies VulcanConfig.CommonType;
