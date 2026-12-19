import { BaseLintConfig, type ILintOverride } from '@venizia/dev-configs/linters';

const SOURCE_FILES = ['**/src/**/*.ts'];

// A glob in an oxlint.config.ts is relative to this folder, so it starts with `**/`.
const noHTTPStatusLiteralRule: ILintOverride = {
  files: SOURCE_FILES,
  // This package cannot import `HTTP.ResultCodes` (see `make/build.mk`): its 400 stays a number.
  rules: {
    '@venizia/prefer-framework-api': ['error', { hooks: false, ignore: ['http-status-literal'] }],
  },
};

const testsAreExempt: ILintOverride = {
  files: ['**/__tests__/**'],
  rules: { '@venizia/prefer-framework-api': 'off' },
};

export default BaseLintConfig.create({
  rules: {
    'typescript/no-deprecated': 'error',
    // This package has no TNullable and does not depend on helpers: the rule reports and does not fix.
    '@venizia/prefer-tnullable': ['error', { source: null }],
  },
  overrides: [noHTTPStatusLiteralRule, testsAreExempt],
});
