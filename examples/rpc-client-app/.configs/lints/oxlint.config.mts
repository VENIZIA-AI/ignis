import { defineConfig } from 'oxlint';
import { ReactOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

const reactConfigs = ReactOxlintConfig.create();

export default defineConfig({
  ...reactConfigs,
  rules: { ...reactConfigs.rules, 'typescript/no-deprecated': 'error' },
});
