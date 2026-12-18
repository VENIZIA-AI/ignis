import { houseConfigs } from '@venizia/dev-configs/linters';

// oxlint runs every other rule; ESLint runs what oxlint cannot: the naming convention and the house rules.
export default [
  ...houseConfigs,
  // The checks report measured numbers of their own tooling (a probe size, a test time), not options a user writes.
  { files: ['src/checks/**'], rules: { '@venizia/no-unit-suffixed-quantity': 'off' } },
];
