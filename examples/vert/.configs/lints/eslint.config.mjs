import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: {
    '@venizia/no-useless-async': 'off',
    '@venizia/prefer-promise-tail': 'off',
    '@venizia/prefer-promise-all': 'off',
  },
};

// oxlint (.configs/oxlint.config.mts) runs every other rule; ESLint runs the naming convention and the house rules.
export default [{ ignores: ['scripts/'] }, ...houseConfigs, UNTIL_FIXED];
