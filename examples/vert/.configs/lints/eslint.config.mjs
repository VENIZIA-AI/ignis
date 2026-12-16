import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: { 'max-depth': 'off', 'arrow-body-style': 'off', '@venizia/no-call-in-loop-head': 'off' },
};

// oxlint (.configs/oxlint.config.mts) runs every other rule; ESLint runs the naming convention and the house rules.
export default [{ ignores: ['scripts/'] }, ...houseConfigs, UNTIL_FIXED];
