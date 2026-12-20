// The react preset. A project points `config` at this file in .configs/linters/lint.toml:
//   config = "node_modules/@venizia/dev-configs/linters/react/oxlint.config.ts"
// (the file name stays `oxlint.config.ts`: that is how bun lint tells this format from an ESLint config).
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
