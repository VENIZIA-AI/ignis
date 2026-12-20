import type { VulcanConfig } from '@venizia/vulcan';

export const agent = {
  list: ['claude'],
  // The Venizia-stack rules (V-B02-001, V-B02-002, V-C08-002, V-C09-001, V-C05-002) ship as a pack, not in the base rules.
  packs: ['venizia'],
  rules: { 'V-W02-001': 'on-user-word' },
  // The session digest names the rules sessions drop most, then prints the minimap shape from .agents/rules.md.
  digest: { oftenDropped: ['P-09', 'V-P02-001', 'V-B00-002', 'B-05', 'P-05', 'P-15', 'W-02'] },
  // Plugins the owner turned off for this repository; vulcan sync writes them into .claude/settings.json.
  claude: {
    settings: {
      enabledPlugins: {
        'figma@claude-plugins-official': false,
        'chrome-devtools-mcp@claude-plugins-official': false,
      },
    },
  },
} satisfies VulcanConfig.AgentType;
