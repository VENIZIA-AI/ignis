import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: {
    '@venizia/no-useless-async': 'off',
    '@venizia/prefer-promise-tail': 'off',
  },
};

// oxlint (.configs/oxlint.config.mts) runs every other rule; ESLint runs the naming convention and the house rules.
// The scenario files run one step after the other against the database (a write, then the read that checks it).
const SEQUENTIAL_SCENARIOS = {
  files: ['src/services/tests/**/*.ts'],
  rules: { '@venizia/prefer-promise-all': 'off' },
};

export default [{ ignores: ['scripts/'] }, ...houseConfigs, UNTIL_FIXED, SEQUENTIAL_SCENARIOS];
