import { defineConfig } from 'oxlint';
import { oxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig({
  ...oxlintConfigs,
  rules: { ...oxlintConfigs.rules, 'typescript/no-deprecated': 'error' },
  overrides: [
    ...(oxlintConfigs.overrides ?? []),
    {
      // The files whose job is writing to the console: the logger itself.
      files: ['**/src/common/quiet-logger.ts'],
      rules: { 'no-console': 'off' },
    },
  ],
});
