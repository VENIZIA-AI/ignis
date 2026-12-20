import { CLIOutput } from '../../common/cli-output';
import { AnyAliasesCommand } from './any-aliases';
import { AsyncContextCommand } from './async-context';
import { AsyncStyleCommand } from './async-style';
import { BindingKeysCommand } from './binding-keys';
import { ClassRenamesCommand } from './class-renames';
import { ConnectorImportsCommand } from './connector-imports';
import { ConstClassesCommand } from './const-classes';
import { DropRedundantCastsCommand } from './drop-redundant-casts';
import { EnvGetCommand } from './env-get';
import { ExecutionClassCommand } from './execution-class';
import { ExecutionScopeCommand } from './execution-scope';
import { FunctionToArrowCommand } from './function-to-arrow';
import { LintScriptsCommand } from './lint-scripts';
import { NamespaceFunctionsCommand } from './namespace-functions';
import { PublicNamesCommand } from './public-names';
import { QuantityOptionsCommand } from './quantity-options';
import { TypedRouteContextCommand } from './typed-route-context';
import { ZodSchemaNamesCommand } from './zod-schema-names';

const USAGE = [
  DropRedundantCastsCommand.USAGE,
  ConstClassesCommand.USAGE,
  AsyncStyleCommand.USAGE,
  NamespaceFunctionsCommand.USAGE,
  ConnectorImportsCommand.USAGE,
  EnvGetCommand.USAGE,
  AnyAliasesCommand.USAGE,
  BindingKeysCommand.USAGE,
  ClassRenamesCommand.USAGE,
  ExecutionClassCommand.USAGE,
  ExecutionScopeCommand.USAGE,
  FunctionToArrowCommand.USAGE,
  TypedRouteContextCommand.USAGE,
  AsyncContextCommand.USAGE,
  PublicNamesCommand.USAGE,
  QuantityOptionsCommand.USAGE,
  ZodSchemaNamesCommand.USAGE,
  LintScriptsCommand.USAGE,
].join('\n\n');

/** The codemods `devz codemod <name>` runs. */
const NAME_LIST = [
  'drop-redundant-casts',
  'const-classes',
  'async-style',
  'namespace-functions',
  'connector-imports',
  'env-get',
  'any-aliases',
  'binding-keys',
  'class-renames',
  'execution-class',
  'execution-scope',
  'async-context',
  'function-to-arrow',
  'typed-route-context',
  'public-names',
  'quantity-options',
  'zod-schema-names',
  'lint-scripts',
];

const NAMES = NAME_LIST.join(', ');

/** A usage error: nothing was read or written. */
const USAGE_ERROR_CODE = 2;

/** The codemods that are style rewrites, not migrations: there is no downgrade of them. */
const NOT_REVERSIBLE = new Set([
  'drop-redundant-casts',
  'const-classes',
  'async-style',
  'env-get',
  'any-aliases',
  'binding-keys',
  'function-to-arrow',
  'typed-route-context',
  'public-names',
  'quantity-options',
  'zod-schema-names',
  'lint-scripts',
  'execution-scope',
  'async-context',
]);

/** `devz codemod <name> [args]`: hands the arguments to the codemod called `name`. */
export class CodemodCommand {
  /** The codemods `devz codemod <name>` runs, in the order `--list` prints them. */
  static readonly NAMES: readonly string[] = NAME_LIST;

  static async run(opts: { root: string; args: string[] }): Promise<number> {
    const { args } = opts;
    const [name, ...rest] = args;

    if (name === '--list') {
      CLIOutput.log(NAME_LIST.join('\n'));

      return 0;
    }

    if (name !== undefined && NOT_REVERSIBLE.has(name) && rest.includes('--reverse')) {
      CLIOutput.error(`devz codemod ${name}: not reversible`);

      return USAGE_ERROR_CODE;
    }

    if (name === 'drop-redundant-casts') {
      return DropRedundantCastsCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'const-classes') {
      return ConstClassesCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'async-style') {
      return AsyncStyleCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'namespace-functions') {
      return NamespaceFunctionsCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'connector-imports') {
      return ConnectorImportsCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'env-get') {
      return EnvGetCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'any-aliases') {
      return AnyAliasesCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'binding-keys') {
      return BindingKeysCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'function-to-arrow') {
      return FunctionToArrowCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'typed-route-context') {
      return TypedRouteContextCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'execution-class') {
      return ExecutionClassCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'execution-scope') {
      return ExecutionScopeCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'async-context') {
      return AsyncContextCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'public-names') {
      return PublicNamesCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'quantity-options') {
      return QuantityOptionsCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'zod-schema-names') {
      return ZodSchemaNamesCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'lint-scripts') {
      return LintScriptsCommand.run({ root: opts.root, args: rest });
    }

    if (name === 'class-renames') {
      return ClassRenamesCommand.run({ root: opts.root, args: rest });
    }

    if (args.includes('--help') || args.includes('-h')) {
      CLIOutput.log(USAGE);

      return 0;
    }

    CLIOutput.error(
      `devz codemod: unknown codemod "${name ?? ''}" | the codemods are: ${NAMES}\n\n${USAGE}`,
    );

    return USAGE_ERROR_CODE;
  }
}
