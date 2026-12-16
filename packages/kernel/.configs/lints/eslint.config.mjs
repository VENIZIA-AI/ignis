import { houseConfigs } from '@venizia/dev-configs/linters';

// Off until the fix PRs land: the three rules are on for every other project.
const UNTIL_FIXED = {
  rules: { 'max-depth': 'off', 'arrow-body-style': 'off', '@venizia/no-call-in-loop-head': 'off' },
};

// oxlint runs every other rule; ESLint runs what oxlint cannot: the naming convention and the house rules.
export default [
  ...houseConfigs,
  // `TInjectOptions` here is inversion's options without `registry` (the kernel supplies it): a wrapper, not a copy.
  {
    ignores: ['**/__tests__/**'],
    rules: { '@venizia/no-shadow-framework-type': ['error', { allow: ['TInjectOptions'] }] },
  },
  UNTIL_FIXED,
];
