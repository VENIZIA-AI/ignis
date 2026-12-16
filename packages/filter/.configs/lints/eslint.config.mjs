import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: { 'max-depth': 'off', 'arrow-body-style': 'off', '@venizia/no-call-in-loop-head': 'off' },
};

// oxlint runs every other rule; ESLint runs what oxlint cannot: the naming convention and the house rules.
export default [
  ...houseConfigs,
  // This package has no TNullable and does not depend on helpers: the rule reports and does not fix.
  { rules: { '@venizia/prefer-tnullable': ['error', { source: null }] } },
  // Nor can it import `HTTP.ResultCodes` (see `make/build.mk`): its 400 stays a number.
  {
    files: ['src/**/*.ts'],
    ignores: ['**/__tests__/**'],
    rules: {
      '@venizia/prefer-framework-api': ['error', { hooks: false, ignore: ['http-status-literal'] }],
    },
  },
  UNTIL_FIXED,
];
