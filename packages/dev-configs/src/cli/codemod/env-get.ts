import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { CodemodFiles } from './files';
import { ImportNames } from './import-names';
import { MemberMoveTable } from './member-moves';
import { NamespaceFunctions } from './namespace-functions/rewriter';
import { CliOutput } from '../../common/cli-output';
import { ImportClauses } from './import-clauses';

const USAGE = `Usage: devz codemod env-get [paths...] [--write [--all] | --check]

Rewrites the type arguments of AppEnvs.get() (also imported as applicationEnvironment) for the
@venizia/ignis-helpers release where get() reads strings:

  get<string>(key)                      becomes  get(key)
  get<string | undefined>(key)          becomes  get(key)
  get<string>(key, { defaultValue })    becomes  get(key, { defaultValue })
  get<R, B>(key, { transform })         becomes  get<R>(key, { transform })

Any other type argument (get<number>(key), get<boolean>(key)) was a cast the new get() no longer allows:
the codemod lists it as "manual" and leaves it. Move the conversion into a transform, or read the
string and convert it where you use it: get(key, { transform: Number }).

A call already in the new form (one type argument and an options literal with a transform) is left alone
and not listed, and a second run changes nothing.

It reads TypeScript files (.ts, .tsx, .mts, .cts) and rewrites only calls whose receiver resolves, from the
scope of the call, to the store: a name imported as applicationEnvironment or AppEnvs from @venizia/ignis,
@venizia/ignis-helpers (or a sub-path), under any local name (import { AppEnvs as Envs } ...), or a const
initialised from such a name in the same or an enclosing scope. A parameter, a local variable, an import from
anywhere else (a barrel of your own included) and a name nothing declares are not the store. Every other
get<...>(key) call (a property, an optional chain, those names) is printed as skipped with its file and line,
and a call with a type argument it cannot place as manual, so run your typecheck after it. A call with one type argument and options
that are not a literal (a variable) is left alone and not listed; one with two type arguments and such options is listed as manual, and so is a number read with such options under --numbers (the codemod cannot see what the options hold). A var declared in a nested block counts as block-scoped (a hoisted one is not followed). A comment between the method name and the parenthesis is dropped. A .js, .cjs or .mjs file
is not read: edit it by hand.

  --write    write the changed files (without it, nothing is written); it needs a path, or --all
  --all      with --write and no path: rewrite every source file under the working directory
  --numbers  also rewrite the number reads: get<number>(key) and get<number>(key, { defaultValue }) become
             get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue }) when the default is a number
             literal. Every other read gets an orElse too, which answers undefined for a missing value and throws
             result.error for a bad one.
             Parser joins the import of the store (as IgnisParser when the file uses that name). Every rewrite is listed ("numbers"). The old call returned
             the environment STRING typed as a number: after the rewrite the read converts it to a number, an unset
             variable still answers undefined (or the default), and a non-numeric value throws at the read
             instead of flowing on as a string. A boolean (the "false" string is truthy) stays manual. So does a number
             read the rewrite would not compile: a defaultValue that is a literal but not a number ('10'), and options
             that are a variable.
  --check    dry run that exits 1 while a file would change or a manual call remains (for CI)
  --help     print this text and exit

With no flag it lists what would change and writes nothing. Inside a git repository it reads the files
git knows, and --write refuses a file with local changes: commit, stash or "git add" it first, so git can undo it.
There is no --reverse: a downgrade restores the files from git.`;

/** The `orElse` of a number read whose default is not known to be a number: an unset variable still answers nothing, so a `defaultValue` applies if there is one, and a bad one throws. */
const MISSING_IS_UNDEFINED =
  'orElse: ({ result }) => { if (result.isMissing) { return undefined; } throw result.error; }';

/** A usage error: nothing was read or written. */
const USAGE_ERROR_CODE = 2;

/** The names the environment store is exported under, and so the receivers `get()` is called on. */
const RECEIVERS = new Set(['applicationEnvironment', 'AppEnvs']);

/** A module that exports the store: the root package and the helpers package, with or without a subpath. */
const STORE_MODULE = /^@venizia\/ignis(?:-helpers)?(?:\/.*)?$/;

class EnvGetFlags {
  static readonly WRITE = '--write';
  static readonly ALL = '--all';
  static readonly NUMBERS = '--numbers';
  static readonly CHECK = '--check';
  static readonly HELP = '--help';
  static readonly HELP_SHORT = '-h';

  static readonly SCHEME_SET = new Set<string>([
    this.WRITE,
    this.ALL,
    this.NUMBERS,
    this.CHECK,
    this.HELP,
    this.HELP_SHORT,
  ]);

  static isValid(value: string): boolean {
    return this.SCHEME_SET.has(value);
  }
}

export interface IEnvGetResult {
  output: string;
  changed: boolean;
  /** How many calls were rewritten. */
  rewritten: number;
  /** The store calls the codemod cannot rewrite: file line (1-based), the first type argument and, when the cause is not the type argument itself, the reason. */
  manual: Array<{ line: number; type: string; reason?: string }>;
  /** With `--numbers`: the lines of the number reads rewritten to a transform (they are counted in `rewritten` too). */
  numbered: number[];
  /** The `get<...>(key)` calls on a receiver the file does not bind to the store (or through an optional chain), left alone and listed: file line (1-based) and the receiver text. */
  skipped: Array<{ line: number; receiver: string }>;
}

/** Rewrites the type arguments of `AppEnvs.get()` calls, the store imported under either of its names. */
export class EnvGet {
  /** The names a declaration in `node` binds, for `node` a scope: a block or file, a function, a loop or a catch clause. */
  private static declarationIn(opts: {
    typescript: typeof import('typescript');
    scope: import('typescript').Node;
    name: string;
  }): import('typescript').Node | undefined {
    const { typescript: ts, scope, name } = opts;

    const bindingNames = (node: import('typescript').BindingName): string[] => {
      if (ts.isIdentifier(node)) {
        return [node.text];
      }

      return node.elements.flatMap((element) => {
        return ts.isBindingElement(element) ? bindingNames(element.name) : [];
      });
    };

    const inDeclarations = (
      declarations: ReadonlyArray<import('typescript').VariableDeclaration>,
    ): import('typescript').Node | undefined => {
      return declarations.find((declaration) => {
        return bindingNames(declaration.name).includes(name);
      });
    };

    const inStatement = (
      statement: import('typescript').Statement,
    ): import('typescript').Node | undefined => {
      if (ts.isVariableStatement(statement)) {
        return inDeclarations(statement.declarationList.declarations);
      }

      if (
        (ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement) ||
          ts.isEnumDeclaration(statement)) &&
        statement.name?.text === name
      ) {
        return statement;
      }

      if (!ts.isImportDeclaration(statement) || statement.importClause === undefined) {
        return undefined;
      }

      const clause = statement.importClause;

      if (clause.name?.text === name) {
        return clause;
      }

      const bindings = clause.namedBindings;

      if (bindings !== undefined && ts.isNamespaceImport(bindings) && bindings.name.text === name) {
        return bindings;
      }

      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        return bindings.elements.find((candidate) => {
          return candidate.name.text === name;
        });
      }

      return undefined;
    };

    if (
      ts.isSourceFile(scope) ||
      ts.isBlock(scope) ||
      ts.isModuleBlock(scope) ||
      ts.isCaseClause(scope) ||
      ts.isDefaultClause(scope)
    ) {
      for (const statement of scope.statements) {
        const found = inStatement(statement);

        if (found !== undefined) {
          return found;
        }
      }

      return undefined;
    }

    if (ts.isFunctionLike(scope)) {
      const parameter = scope.parameters.find((candidate) => {
        return bindingNames(candidate.name).includes(name);
      });

      if (parameter !== undefined) {
        return parameter;
      }

      return ts.isFunctionExpression(scope) && scope.name?.text === name ? scope : undefined;
    }

    if (
      (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) &&
      scope.initializer !== undefined &&
      ts.isVariableDeclarationList(scope.initializer)
    ) {
      return inDeclarations(scope.initializer.declarations);
    }

    if (ts.isCatchClause(scope) && scope.variableDeclaration !== undefined) {
      return inDeclarations([scope.variableDeclaration]);
    }

    return undefined;
  }

  /**
   * Whether `identifier` refers to the environment store: the binding the name resolves to, from the
   * innermost scope outwards, is an import of `applicationEnvironment` or `AppEnvs` from the store module
   * (aliased or not), or a `const` that is initialised from such a name. A parameter, a local, an import
   * from anywhere else and a name nothing declares are not the store.
   */
  static isStore(opts: {
    typescript: typeof import('typescript');
    identifier: import('typescript').Identifier;
  }): boolean {
    return EnvGet.storeImport(opts) !== undefined;
  }

  /** The import specifier of the store that `identifier` resolves to (through const aliases), or `undefined` when it is not the store. */
  static storeImport(opts: {
    typescript: typeof import('typescript');
    identifier: import('typescript').Identifier;
    seen?: Set<import('typescript').Node>;
  }): import('typescript').ImportSpecifier | undefined {
    const { typescript: ts, identifier } = opts;
    const seen = opts.seen ?? new Set<import('typescript').Node>();

    if (seen.has(identifier)) {
      return undefined;
    }

    seen.add(identifier);

    for (
      let scope: import('typescript').Node | undefined = identifier.parent;
      scope !== undefined;
      scope = scope.parent
    ) {
      const declaration = EnvGet.declarationIn({ typescript: ts, scope, name: identifier.text });

      if (declaration === undefined) {
        continue;
      }

      if (ts.isImportSpecifier(declaration)) {
        const importDeclaration = declaration.parent.parent.parent;

        return ts.isStringLiteral(importDeclaration.moduleSpecifier) &&
          STORE_MODULE.test(importDeclaration.moduleSpecifier.text) &&
          RECEIVERS.has((declaration.propertyName ?? declaration.name).text)
          ? declaration
          : undefined;
      }

      if (
        ts.isVariableDeclaration(declaration) &&
        (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 &&
        ts.isIdentifier(declaration.name) &&
        declaration.initializer !== undefined &&
        ts.isIdentifier(declaration.initializer)
      ) {
        return EnvGet.storeImport({ typescript: ts, identifier: declaration.initializer, seen });
      }

      return undefined;
    }

    return undefined;
  }

  static rewrite(opts: {
    typescript: typeof import('typescript');
    fileName: string;
    source: string;
    /** `--numbers`: rewrite `get<number>(key)` and `get<number>(key, { defaultValue })` to a `Parser.toNumber` transform. */
    numbers?: boolean;
  }): IEnvGetResult {
    const { typescript: ts, fileName, source, numbers = false } = opts;
    const language = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, language);
    const edits: Array<{ start: number; end: number; text: string }> = [];
    const manual: Array<{ line: number; type: string; reason?: string }> = [];
    const skipped: Array<{ line: number; receiver: string }> = [];
    const numbered: number[] = [];
    let rewrittenCalls = 0;
    const parser = ImportNames.resolve({
      typescript: ts,
      sourceFile: file,
      name: 'Parser',
      modules: MemberMoveTable.VALUE_MODULES,
    });
    let isParserImported = parser.isImported;

    const lineOf = (node: import('typescript').Node): number => {
      return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    };

    /** `string`, or `string | undefined` (the type `get(key)` already answers): the type argument can go. */
    const isStringType = (node: import('typescript').TypeNode): boolean => {
      if (node.kind === ts.SyntaxKind.StringKeyword) {
        return true;
      }

      if (ts.isParenthesizedTypeNode(node)) {
        return isStringType(node.type);
      }

      if (ts.isUnionTypeNode(node) && node.types.length === 2) {
        const parts = node.types.map((part) => {
          return part.kind;
        });

        return (
          parts.includes(ts.SyntaxKind.StringKeyword) &&
          parts.includes(ts.SyntaxKind.UndefinedKeyword)
        );
      }

      return false;
    };

    /** An options literal that already carries a `transform`: the call is in the new form. */
    const hasTransform = (node: import('typescript').Expression | undefined): boolean => {
      return (
        node !== undefined &&
        ts.isObjectLiteralExpression(node) &&
        node.properties.some((property) => {
          return (
            property.name !== undefined &&
            ts.isIdentifier(property.name) &&
            property.name.text === 'transform'
          );
        })
      );
    };

    /** `number`, or `number | undefined`: the types `--numbers` rewrites. */
    const isNumberType = (node: import('typescript').TypeNode): boolean => {
      if (node.kind === ts.SyntaxKind.NumberKeyword) {
        return true;
      }

      if (ts.isParenthesizedTypeNode(node)) {
        return isNumberType(node.type);
      }

      if (ts.isUnionTypeNode(node) && node.types.length === 2) {
        const parts = node.types.map((part) => {
          return part.kind;
        });

        return (
          parts.includes(ts.SyntaxKind.NumberKeyword) &&
          parts.includes(ts.SyntaxKind.UndefinedKeyword)
        );
      }

      return false;
    };

    /** A literal that is not a number: a `defaultValue` of this kind matches no overload of the rewritten call. */
    const isNonNumericLiteral = (node: import('typescript').Expression): boolean => {
      return (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node) ||
        ts.isRegularExpressionLiteral(node) ||
        ts.isArrayLiteralExpression(node) ||
        ts.isObjectLiteralExpression(node) ||
        node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword ||
        node.kind === ts.SyntaxKind.NullKeyword
      );
    };

    /** An options literal whose `defaultValue` is a literal that is not a number (`{ defaultValue: '10' }`). */
    const hasNonNumericDefault = (node: import('typescript').Expression | undefined): boolean => {
      return (
        node !== undefined &&
        ts.isObjectLiteralExpression(node) &&
        node.properties.some((property) => {
          return (
            ts.isPropertyAssignment(property) &&
            (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
            property.name.text === 'defaultValue' &&
            isNonNumericLiteral(property.initializer)
          );
        })
      );
    };

    /** Whether an options literal surely gives a number as `defaultValue`: an unset variable then never reaches the transform. A spread written after it could replace it. */
    const hasNumberDefault = (node: import('typescript').Expression | undefined): boolean => {
      if (node === undefined || !ts.isObjectLiteralExpression(node)) {
        return false;
      }

      const last = node.properties
        .filter((property) => {
          return (
            ts.isSpreadAssignment(property) ||
            property.name?.getText(file).replace(/['"]/g, '') === 'defaultValue'
          );
        })
        .at(-1);

      if (last === undefined || !ts.isPropertyAssignment(last)) {
        return false;
      }

      const value = last.initializer;

      return ts.isNumericLiteral(
        ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.MinusToken
          ? value.operand
          : value,
      );
    };

    /** Adds `Parser` to the import of the store, once per file: on its own line inside a multi-line import, after the last name in a one-line one, in a new import beside one that cannot bring it in (type-only, or from a module that does not export it). */
    const addParserImport = (storeImport: import('typescript').ImportSpecifier): void => {
      if (isParserImported) {
        return;
      }

      isParserImported = true;

      const declaration = storeImport.parent.parent.parent;
      const named = storeImport.parent;
      const specifier = ImportNames.specifierOf({ name: 'Parser', local: parser.local });
      const module = NamespaceFunctions.moduleOf({ declaration });
      const isExported = MemberMoveTable.VALUE_MODULES.includes(module);

      if (ImportClauses.isTypeOnly(declaration.importClause) || !isExported) {
        const quote = declaration.moduleSpecifier.getText(file).charAt(0);

        edits.push({
          start: declaration.getEnd(),
          end: declaration.getEnd(),
          text: `\nimport { ${specifier} } from ${quote}${isExported ? module : MemberMoveTable.VALUE_MODULES[0]}${quote};`,
        });

        return;
      }

      const last = named.elements[named.elements.length - 1];
      const lastLine = file.getLineAndCharacterOfPosition(last.getStart(file)).line;
      const isMultiLine = file.getLineAndCharacterOfPosition(named.getStart(file)).line < lastLine;

      if (!isMultiLine) {
        edits.push({ start: last.getEnd(), end: last.getEnd(), text: `, ${specifier}` });

        return;
      }

      const lineStart = file.getLineStarts()[lastLine];
      const indent = source.slice(lineStart, last.getStart(file)).match(/^\s*/)?.[0] ?? '';
      const lineBreak = source.includes('\r\n') ? '\r\n' : '\n';

      edits.push({
        start: last.getEnd(),
        end: last.getEnd(),
        text: `,${lineBreak}${indent}${specifier}`,
      });
    };

    /** Puts `transform` first in the options literal, keeping its layout: `{}` becomes `{ transform }`, a multi-line literal gets the property on its own line. */
    const insertTransform = (
      options: import('typescript').ObjectLiteralExpression,
      transform: string,
    ): void => {
      const open = options.getStart(file) + 1;
      const [first] = options.properties;

      if (first === undefined) {
        const inner = source.slice(open, options.getEnd() - 1);

        edits.push(
          inner.trim() === ''
            ? { start: open, end: options.getEnd() - 1, text: ` ${transform} ` }
            : { start: open, end: open, text: ` ${transform}` },
        );

        return;
      }

      const between = source.slice(open, first.getStart(file));

      if (between.includes('\n')) {
        const firstLineStart =
          file.getLineStarts()[file.getLineAndCharacterOfPosition(first.getStart(file)).line];
        const indent = source.slice(firstLineStart, first.getStart(file)).match(/^\s*/)?.[0] ?? '';
        const lineBreak = between.includes('\r\n') ? '\r\n' : '\n';

        edits.push({ start: open, end: open, text: `${lineBreak}${indent}${transform},` });

        return;
      }

      edits.push({
        start: open,
        end: open,
        text: ` ${transform},${/^\s/.test(between) ? '' : ' '}`,
      });
    };

    const rewriteNumberRead = (args: {
      node: import('typescript').CallExpression;
      storeImport: import('typescript').ImportSpecifier;
      first: import('typescript').TypeNode;
      options: import('typescript').Expression | undefined;
      start: number;
      end: number;
    }): void => {
      const { node, storeImport, first, options, start, end } = args;

      if (hasNonNumericDefault(options)) {
        manual.push({
          line: lineOf(node),
          type: first.getText(file),
          reason:
            'the defaultValue is a literal that is not a number: the rewritten call matches no overload (and would return that value as it is), so give it a number or convert it where you use it',
        });
      } else {
        addParserImport(storeImport);

        const reader = hasNumberDefault(options) ? '' : `, ${MISSING_IS_UNDEFINED}`;
        const transform = `transform: (raw) => ${parser.local}.toNumber({ input: raw${reader} })`;

        edits.push({ start, end, text: '' });

        if (options !== undefined && ts.isObjectLiteralExpression(options)) {
          insertTransform(options, transform);
        } else {
          const insertAt = node.arguments[0].getEnd();

          edits.push({ start: insertAt, end: insertAt, text: `, { ${transform} }` });
        }

        numbered.push(lineOf(node));
        rewrittenCalls += 1;
      }
    };

    const visit = (node: import('typescript').Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.typeArguments !== undefined &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'get'
      ) {
        const callee = node.expression;
        const isOptional =
          node.questionDotToken !== undefined || callee.questionDotToken !== undefined;

        const storeImport =
          !isOptional && ts.isIdentifier(callee.expression)
            ? EnvGet.storeImport({ typescript: ts, identifier: callee.expression })
            : undefined;

        if (storeImport !== undefined) {
          const [first] = node.typeArguments;
          const start = callee.name.getEnd();
          const end = node.arguments.pos - 1;
          const options = node.arguments[1];
          const isTwo = node.typeArguments.length === 2;
          const isPlainLiteral =
            options !== undefined &&
            ts.isObjectLiteralExpression(options) &&
            !hasTransform(options);
          // `get<number>(key)`, `get<number>(key, { defaultValue })` and `get<number, B>(key, { defaultValue })` are one read.
          const isNumberRead =
            numbers &&
            isNumberType(first) &&
            ((!isTwo &&
              !hasTransform(options) &&
              (options === undefined || ts.isObjectLiteralExpression(options))) ||
              (isTwo && isPlainLiteral));
          // `--numbers`: a number read (one type argument or two) with options the codemod cannot read. It cannot see
          // whether they hold a transform, so the call is listed, not left silently.
          const isNumberReadWithVariableOptions =
            numbers &&
            isNumberType(first) &&
            options !== undefined &&
            !ts.isObjectLiteralExpression(options);

          if (isNumberReadWithVariableOptions) {
            manual.push({
              line: lineOf(node),
              type: first.getText(file),
              reason: `the options are not an object literal, so the codemod cannot see whether they hold a transform: put the number transform in them by hand, for example { ...options, transform: (raw) => Parser.toNumber({ input: raw, ${MISSING_IS_UNDEFINED} }) }`,
            });
          } else if (isNumberRead) {
            rewriteNumberRead({ node, storeImport, first, options, start, end });
          } else if (isTwo && options !== undefined && !ts.isObjectLiteralExpression(options)) {
            // `get<R, B>(key, options)` with options in a variable: the codemod cannot see whether they hold a
            // transform or a default of the right type, and `get<R>(key, options)` may not compile with them.
            manual.push({
              line: lineOf(node),
              type: first.getText(file),
              reason:
                'two type arguments and options that are not an object literal, so the codemod cannot see what they hold: drop the second type argument by hand once the options carry a transform',
            });
          } else if (isTwo && hasTransform(options)) {
            // `get<R, B>(key, { transform })` keeps R, even when R is `string`: a second run leaves
            // `get<string>(key, { transform })` alone.
            edits.push({ start, end, text: `<${first.getText(file)}>` });
            rewrittenCalls += 1;
          } else if (
            !isTwo &&
            options !== undefined &&
            (hasTransform(options) || !ts.isObjectLiteralExpression(options))
          ) {
            // One type argument and a transform: the new form. One type argument and options that are not a
            // literal (a variable): the codemod cannot see what they hold, and what it just left in
            // `get<R, B>(key, options)` would otherwise be listed on the next run; the typecheck names a bad one.
            // Nothing to do and nothing to list.
          } else if (isStringType(first) && (!isTwo || isPlainLiteral)) {
            // `string` is what get() returns without a transform, so the type arguments carry nothing: a literal
            // without a transform reads the same with one type argument or two.
            edits.push({ start, end, text: '' });
            rewrittenCalls += 1;
          } else {
            manual.push({ line: lineOf(node), type: first.getText(file) });
          }
        } else if (node.arguments.length > 0 && !ts.isObjectLiteralExpression(node.arguments[0])) {
          // Every other `x.get<T>(key)` is listed, never hidden: a name the file does not bind to the store, a
          // property, a parameter or an optional chain. A container lookup shares the shape (its first
          // argument is an object literal, so it is not listed).
          skipped.push({ line: lineOf(node), receiver: callee.expression.getText(file) });
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(file);

    if (edits.length === 0) {
      return { output: source, changed: false, rewritten: 0, manual, numbered, skipped };
    }

    let output = source;

    const sortedEdits = [...edits].sort((left, right) => {
      return right.start - left.start;
    });

    for (const edit of sortedEdits) {
      output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    }

    return {
      output,
      changed: output !== source,
      rewritten: rewrittenCalls,
      manual,
      numbered,
      skipped,
    };
  }
}

/** `devz codemod env-get [paths...] [--write | --check]`: rewrites the type arguments of `AppEnvs.get()` (and `applicationEnvironment.get()`). */
export class EnvGetCommand {
  static readonly USAGE = USAGE;

  static async run(opts: { root: string; args: string[] }): Promise<number> {
    const { root, args } = opts;

    if (args.includes(EnvGetFlags.HELP) || args.includes(EnvGetFlags.HELP_SHORT)) {
      CliOutput.log(USAGE);

      return 0;
    }

    const flags = args.filter((argument) => {
      return argument.startsWith('-');
    });
    const paths = args.filter((argument) => {
      return !argument.startsWith('-');
    });
    const unknown = flags.filter((flag) => {
      return !EnvGetFlags.isValid(flag);
    });

    if (unknown.length > 0) {
      CliOutput.error(
        `devz codemod: unknown option ${unknown
          .map((flag) => {
            return `"${flag}"`;
          })
          .join(', ')}\n${USAGE}`,
      );

      return USAGE_ERROR_CODE;
    }

    const isWrite = flags.includes(EnvGetFlags.WRITE);
    const isCheck = flags.includes(EnvGetFlags.CHECK);
    const isNumbers = flags.includes(EnvGetFlags.NUMBERS);

    if (isWrite && isCheck) {
      CliOutput.error(
        `devz codemod: ${EnvGetFlags.WRITE} and ${EnvGetFlags.CHECK} contradict each other\n${USAGE}`,
      );

      return USAGE_ERROR_CODE;
    }

    const refusal = CodemodFiles.refusal({
      command: 'env-get',
      isWrite,
      isAll: flags.includes(EnvGetFlags.ALL),
      paths,
    });

    if (refusal) {
      CliOutput.error(`${refusal}\n${USAGE}`);

      return USAGE_ERROR_CODE;
    }

    let typescript: typeof import('typescript');

    try {
      const loaded = await import('typescript');
      typescript = loaded.default;
    } catch {
      CliOutput.error('devz codemod: the "typescript" package is required to read your sources');

      return 1;
    }

    const targets = (paths.length > 0 ? paths : ['.']).map((path) => {
      return resolve(root, path);
    });
    let changedCount = 0;
    let callCount = 0;
    let manualCount = 0;
    let skippedCount = 0;
    let numberedCount = 0;
    const manualByType = new Map<string, number>();
    let refusedCount = 0;

    for (const target of targets) {
      const files = CodemodFiles.collect({ target });
      const dirty = isWrite ? CodemodFiles.dirty({ target }) : undefined;

      if (files.length === 0 && paths.length > 0) {
        CliOutput.warn(
          `devz codemod: no source files under "${relative(root, target) || target}" (git ignores the path, or it holds none): nothing was read`,
        );
      }

      for (const file of files) {
        const source = readFileSync(file, 'utf8');

        if (!/\.\s*get\b/.test(source)) {
          continue;
        }

        const result = EnvGet.rewrite({
          typescript,
          fileName: file,
          source,
          numbers: isNumbers,
        });
        const shown = relative(root, file).split('\\').join('/') || file;

        for (const item of result.manual) {
          manualCount += 1;
          manualByType.set(item.type, (manualByType.get(item.type) ?? 0) + 1);
          CliOutput.warn(
            `manual  ${shown}:${item.line}  get<${item.type}>: ${
              item.reason ??
              'a type argument the rewrite cannot place (not string or string | undefined, or two type arguments without an options argument): a number or other conversion goes in a transform, for example get(key, { transform: Number })'
            }`,
          );
        }

        for (const line of result.numbered) {
          numberedCount += 1;
          CliOutput.log(
            `numbers  ${shown}:${line}  get<number> rewritten to a transform: the value is now a real number and a non-numeric value throws at the read`,
          );
        }

        for (const call of result.skipped) {
          skippedCount += 1;
          CliOutput.warn(
            `skipped  ${shown}:${call.line}  ${call.receiver}.get<...>(): the receiver is not bound to applicationEnvironment or AppEnvs in this file (a property, a parameter, an optional chain or another object): check it by hand if it is the environment store`,
          );
        }

        if (!result.changed) {
          continue;
        }

        if (dirty?.has(file)) {
          refusedCount += 1;
          CliOutput.warn(
            `refused  ${shown}  has local changes (commit, stash or "git add" them, then run again)`,
          );
          continue;
        }

        changedCount += 1;
        callCount += result.rewritten;
        CliOutput.log(
          `${isWrite ? 'changed' : 'would change'}  ${shown}  (${result.rewritten} call(s))`,
        );

        if (isWrite) {
          writeFileSync(file, result.output);
        }
      }
    }

    CliOutput.log(
      `devz codemod env-get: ${changedCount} file(s) ${isWrite ? 'changed' : 'would change'}, ${callCount} call(s) ${isWrite ? 'rewritten' : 'would be rewritten'}, ${manualCount} manual, ${skippedCount} skipped` +
        (isNumbers ? `, ${numberedCount} number read(s) rewritten` : '') +
        (refusedCount > 0 ? `, ${refusedCount} refused` : ''),
    );

    if (manualByType.size > 0) {
      const counts = [...manualByType.entries()]
        .sort((left, right) => {
          return right[1] - left[1];
        })
        .map(([typeText, count]) => {
          return `${typeText} x${count}`;
        })
        .join(', ');

      CliOutput.log(`manual by type argument: ${counts}`);
    }

    if (!isWrite && changedCount > 0) {
      CliOutput.log(
        `Nothing was written. Run again with ${EnvGetFlags.WRITE} to apply, then run your typecheck.`,
      );
    }

    if (isWrite && refusedCount > 0) {
      return 1;
    }

    return isCheck && (changedCount > 0 || manualCount > 0) ? 1 : 0;
  }
}
