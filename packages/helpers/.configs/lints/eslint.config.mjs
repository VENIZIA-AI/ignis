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
  // TNullable lives in this package, so it is imported from its own source.
  { rules: { '@venizia/prefer-tnullable': ['error', { source: '@/common/types' }] } },
  UNTIL_FIXED,
];
