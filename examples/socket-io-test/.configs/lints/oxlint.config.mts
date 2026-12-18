import { defineConfig } from 'oxlint';
import { oxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig({
  ...oxlintConfigs,
  rules: { ...oxlintConfigs.rules, 'typescript/no-deprecated': 'error' },
});
