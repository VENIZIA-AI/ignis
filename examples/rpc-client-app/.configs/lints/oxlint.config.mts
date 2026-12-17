import { defineConfig } from 'oxlint';
import { ReactOxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

const reactConfigs = ReactOxlintConfigs.create();

export default defineConfig({
  ...reactConfigs,
  rules: { ...reactConfigs.rules, 'typescript/no-deprecated': 'error' },
});
