import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: {
    '@venizia/no-useless-async': 'off',
    '@venizia/prefer-promise-tail': 'off',
    '@venizia/prefer-promise-all': 'off',
  },
};

// oxlint runs every other rule; ESLint runs what oxlint cannot: the naming convention and the house rules.
export default [
  ...houseConfigs,
  // The server reads its host, port and log folder from the process itself: `AppEnvs` keeps only the
  // names under the configured prefix.
  {
    files: ['src/applications/server.ts'],
    rules: {
      '@venizia/prefer-framework-api': ['error', { hooks: false, ignore: ['process-env'] }],
    },
  },
  UNTIL_FIXED,
];
