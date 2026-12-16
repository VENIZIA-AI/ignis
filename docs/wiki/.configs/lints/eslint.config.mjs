import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: { 'max-depth': 'off', 'arrow-body-style': 'off', '@venizia/no-call-in-loop-head': 'off' },
};

// oxlint runs every other rule; ESLint runs what oxlint cannot: the naming convention and the house rules.
// The shared theme folder belongs to VULCAN: change the canonical copy there, never this one.
export default [{ ignores: ['site/.vitepress/theme/shared/**'] }, ...houseConfigs, UNTIL_FIXED];
