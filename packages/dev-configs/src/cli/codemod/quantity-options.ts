import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type ts from 'typescript';
import { CLIOutput } from '../../common/cli-output';
import { BindingKeysCommand } from './binding-keys';
import { CodemodFile } from './files';
import { ImportName } from './import-names';

type TTypeScript = typeof ts;

const USAGE = `Usage: devz codemod quantity-options [paths...] [--write [--all] | --check]

Moves the duration and size options of IGNIS from the old shape to { value, unit }. It asks the type checker, so it
touches only a property whose type is an IGNIS option: a key the IGNIS types still declare as "?: never" (the old
name), or a key that takes a duration or a size object now.

  - A renamed key moves to its new name and its value is wrapped, the unit coming from the old name:
    { timeoutMs: 5000 } -> { timeout: { value: 5000, unit: DurationUnits.MILLISECOND } },
    Execution.sleep({ ms }) -> Execution.sleep({ duration: { value: ms, unit: DurationUnits.MILLISECOND } }),
    { maxBytes: 1024 } -> { maxSize: { value: 1024, unit: SizeUnits.BYTE } },
    { scheduleMs: [100, 200] } -> { schedule: [{ value: 100, ... }, { value: 200, ... }] }.
    The value may be any expression of type number; one that can be undefined is listed to you instead.
  - A key that kept its name and now takes an object, given a plain number literal, wraps it in the unit that key had:
    { shutdownTimeout: 15_000 } -> { shutdownTimeout: { value: 15_000, unit: DurationUnits.MILLISECOND } }.
    Only keys whose old unit is the same in every IGNIS option are rewritten (idleTimeout and maxAge in seconds, the
    other time keys in milliseconds, the size keys in bytes).
  - DurationUnits and SizeUnits are imported from @venizia/ignis-helpers/common when the file does not have them.

It lists, with the line, and leaves to you: a number that is not a literal at a key that kept its name (its unit is
not in the code), a key whose old unit varied (expiresIn, ttl, interval, duration, cacheTTL; the one exception is a type that still
carries one retired key such as seconds?: never, which gives the unit), a negative number (it is an error now), a
function value
(getDelayMs, readRetryAfterMs), a renamed key the table does not know, and a value that can be undefined. It does not
read what a callback receives (elapsedMs, nextDelayMs, durationMs), a property assigned later (options.timeout = 5),
a positional argument, or .js files: run your typecheck and tests afterwards.

  --write    write the changed files (without it, nothing is written); it needs a path, or --all
  --all      with --write and no path: rewrite every source file under the working directory
  --check    dry run that exits 1 while a file would change or a line is left to you (for CI)
  --help     print this text and exit

There is no --reverse.`;

/** The mark a file may start with: the program's text has none. */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfeff);

/** A usage error: nothing was read or written. */
const USAGE_ERROR_CODE = 2;

class QuantityOptionsFlags {
  static readonly WRITE = '--write';
  static readonly ALL = '--all';
  static readonly CHECK = '--check';
  static readonly HELP = '--help';
  static readonly HELP_SHORT = '-h';

  static readonly SCHEME_SET = new Set<string>([
    this.WRITE,
    this.ALL,
    this.CHECK,
    this.HELP,
    this.HELP_SHORT,
  ]);

  static isValid(value: string): boolean {
    return this.SCHEME_SET.has(value);
  }
}

/** One unit of a quantity: the class that names it, the member, and the kind of quantity it measures. */
interface IQuantityUnit {
  owner: string;
  member: string;
  /** The literal of a `unit` type that tells a duration ('millisecond') from a size ('byte'). */
  kind: string;
}

/** The units the old option names and the old numbers were in. */
export class QuantityUnits {
  static readonly MILLISECOND: IQuantityUnit = {
    owner: 'DurationUnits',
    member: 'MILLISECOND',
    kind: 'millisecond',
  };

  static readonly SECOND: IQuantityUnit = {
    owner: 'DurationUnits',
    member: 'SECOND',
    kind: 'millisecond',
  };

  static readonly MINUTE: IQuantityUnit = {
    owner: 'DurationUnits',
    member: 'MINUTE',
    kind: 'millisecond',
  };

  static readonly HOUR: IQuantityUnit = {
    owner: 'DurationUnits',
    member: 'HOUR',
    kind: 'millisecond',
  };

  static readonly BYTE: IQuantityUnit = { owner: 'SizeUnits', member: 'BYTE', kind: 'byte' };
}

/** A key the IGNIS types still declare as "?: never": its new name, and the unit its number was in. */
interface IRenamedOption {
  oldKey: string;
  newKey: string;
  /** Absent for a rename that keeps a plain number (tokenBytes -> tokenLength). */
  unit?: IQuantityUnit;
  /** A list of durations: each element is wrapped. */
  isList?: boolean;
  /** A function that returned a number: its result changed type, which only a person can follow. */
  isFunction?: boolean;
}

export class QuantityOptionTable {
  static readonly RENAMED: ReadonlyArray<IRenamedOption> = [
    ...[
      ['timeoutMs', 'timeout'],
      ['initialDelayMs', 'initialDelay'],
      ['maxDelayMs', 'maxDelay'],
      ['maxTotalMs', 'maxTotal'],
      ['perAttemptTimeoutMs', 'perAttemptTimeout'],
      ['acquireTimeoutMs', 'acquireTimeout'],
      ['poolAcquireTimeoutMs', 'poolAcquireTimeout'],
      ['cacheTTLMs', 'cacheTTL'],
      ['cacheTtlMs', 'cacheTTL'],
      ['cooldownMs', 'cooldown'],
      ['cacheMaxAgeMs', 'cacheMaxAge'],
      ['reconnectDelayMs', 'reconnectDelay'],
      ['baseDelayMs', 'baseDelay'],
      ['dataSourceCloseTimeoutMs', 'dataSourceCloseTimeout'],
      ['taskTimeoutMs', 'taskTimeout'],
      ['taskIntervalMs', 'taskInterval'],
      ['searchTimeMs', 'searchTime'],
      ['idleTimeoutMs', 'idleTimeout'],
      ['ms', 'duration'],
    ].map(([oldKey, newKey]) => {
      return { oldKey, newKey, unit: QuantityUnits.MILLISECOND };
    }),
    ...[
      ['cacheTTLSeconds', 'cacheTTL'],
      ['cacheTtlSeconds', 'cacheTTL'],
      ['cacheTtl', 'cacheTTL'],
      ['signLifetimeSeconds', 'signLifetime'],
      ['acceptMaxAgeSeconds', 'acceptMaxAge'],
      ['clockToleranceSeconds', 'clockTolerance'],
      ['connectionTimeoutSeconds', 'connectionTimeout'],
      // `seconds` is two options: GRPCTimeoutGuard.restore (timeout) and RedisHelper.expire (expiresIn).
      ['seconds', 'timeout'],
      ['seconds', 'expiresIn'],
    ].map(([oldKey, newKey]) => {
      return { oldKey, newKey, unit: QuantityUnits.SECOND };
    }),
    { oldKey: 'expiresInMinutes', newKey: 'expiresIn', unit: QuantityUnits.MINUTE },
    { oldKey: 'codeExpiryMinutes', newKey: 'codeExpiry', unit: QuantityUnits.MINUTE },
    { oldKey: 'tokenExpiryHours', newKey: 'tokenExpiry', unit: QuantityUnits.HOUR },
    ...[
      ['maxBytes', 'maxSize'],
      ['minBytes', 'minSize'],
      ['maxPayloadLength', 'maxPayloadSize'],
      ['maxAttachmentBytes', 'maxAttachmentSize'],
      ['messageSize', 'maxMessageSize'],
    ].map(([oldKey, newKey]) => {
      return { oldKey, newKey, unit: QuantityUnits.BYTE };
    }),
    { oldKey: 'scheduleMs', newKey: 'schedule', unit: QuantityUnits.MILLISECOND, isList: true },
    { oldKey: 'getDelayMs', newKey: 'getDelay', isFunction: true },
    { oldKey: 'readRetryAfterMs', newKey: 'readRetryAfter', isFunction: true },
    { oldKey: 'tokenBytes', newKey: 'tokenLength' },
  ];

  /**
   * The keys that kept their name and now take an object, with the unit their number was in. A key that
   * was in a different unit in two IGNIS options (expiresIn, ttl, interval, duration, cacheTTL) is not here.
   */
  static readonly KEPT: ReadonlyMap<string, IQuantityUnit> = new Map<string, IQuantityUnit>([
    ...[
      'timeout',
      'shutdownTimeout',
      'heartbeatInterval',
      'heartbeatTimeout',
      'authTimeout',
      'authenticateTimeout',
      'pingInterval',
      'lockDuration',
      'connectTimeout',
      'requestTimeout',
      'retryDelay',
      'sessionTimeout',
      'rebalanceTimeout',
      'metadataMaxAge',
      'maxWaitTime',
      'autocommit',
      'delay',
    ].map((key): [string, IQuantityUnit] => {
      return [key, QuantityUnits.MILLISECOND];
    }),
    ...['idleTimeout', 'maxAge'].map((key): [string, IQuantityUnit] => {
      return [key, QuantityUnits.SECOND];
    }),
    ...['backpressureLimit', 'partSize', 'maxSize', 'maxRequestBodySize'].map(
      (key): [string, IQuantityUnit] => {
        return [key, QuantityUnits.BYTE];
      },
    ),
  ]);
}

/** The modules that export DurationUnits and SizeUnits as values. */
const UNIT_MODULES = ['@venizia/ignis-helpers/common', '@venizia/ignis-helpers', '@venizia/ignis'];

/** The module a new import of the units comes from. */
const UNIT_IMPORT_MODULE = '@venizia/ignis-helpers/common';

/** The literals of a duration's and a size's `unit` type that tell the two apart. */
const DURATION_LITERAL = QuantityUnits.MILLISECOND.kind;

const SIZE_LITERAL = QuantityUnits.BYTE.kind;

/** The packages whose types the codemod reads: a declaration of any other package is the project's own. */
const IGNIS_PACKAGE_NAMES = new Set([
  '@venizia/ignis',
  '@venizia/ignis-helpers',
  '@venizia/ignis-kernel',
  '@venizia/ignis-boot',
  '@venizia/ignis-connectors',
  '@venizia/ignis-worker',
  '@venizia/ignis-inversion',
  '@venizia/ignis-filter',
]);

/** Where an IGNIS package is installed, for a declaration file with no package.json above it. */
const IGNIS_INSTALLED = /[\\/]node_modules[\\/]@venizia[\\/]ignis(?:-[a-z-]+)?[\\/]/;

interface IEdit {
  start: number;
  end: number;
  text: string;
}

export interface IQuantityOptionsResult {
  output: string;
  changed: boolean;
  rewritten: number;
  manual: Array<{ line: number; reason: string }>;
}

type TProperty = ts.PropertyAssignment | ts.ShorthandPropertyAssignment;

export class QuantityOptionsCodemod {
  /** The members of a union, or the type itself. */
  private static members(opts: { type: ts.Type }): ts.Type[] {
    const { type } = opts;

    return type.isUnion() ? type.types : [type];
  }

  /**
   * What a property type holds: the literal that tells a duration (millisecond) from a size (byte), read from the
   * `unit` of an object type that has a `value` and a `unit`, or of the elements of a list of them. Undefined for any other type.
   */
  private static literalOf(opts: {
    typescript: TTypeScript;
    checker: ts.TypeChecker;
    type: ts.Type;
    location: ts.Node;
  }): string | undefined {
    const { typescript, checker, type, location } = opts;

    const candidates = QuantityOptionsCodemod.members({ type });

    for (const member of candidates) {
      const element = checker.isArrayType(member)
        ? checker.getIndexTypeOfType(member, typescript.IndexKind.Number)
        : undefined;
      const shape = element ?? member;
      const unit = shape.getProperty('unit');

      if (!shape.getProperty('value') || !unit) {
        continue;
      }

      const literals = QuantityOptionsCodemod.members({
        type: checker.getTypeOfSymbolAtLocation(unit, location),
      }).flatMap((literal) => {
        return literal.isStringLiteral() ? [literal.value] : [];
      });

      if (literals.includes(DURATION_LITERAL)) {
        return DURATION_LITERAL;
      }

      if (literals.includes(SIZE_LITERAL)) {
        return SIZE_LITERAL;
      }
    }

    return undefined;
  }

  /** Whether every member of the type is a number: not a union with `undefined`. */
  private static isPlainNumber(opts: { typescript: TTypeScript; type: ts.Type }): boolean {
    const { typescript, type } = opts;

    return QuantityOptionsCodemod.members({ type }).every((member) => {
      return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
    });
  }

  /** Whether the declaration is `key?: never`. */
  private static isNeverDeclaration(opts: {
    typescript: TTypeScript;
    declaration: ts.Declaration | undefined;
  }): boolean {
    const { typescript, declaration } = opts;

    return (
      declaration !== undefined &&
      typescript.isPropertySignature(declaration) &&
      declaration.type?.kind === typescript.SyntaxKind.NeverKeyword
    );
  }

  /** A non-negative number written out: `5000`, `1_000`. */
  private static isNumberLiteral(opts: { typescript: TTypeScript; node: ts.Expression }): boolean {
    return opts.typescript.isNumericLiteral(opts.node);
  }

  /** `-1`: it used to mean no limit or no delay and is an error now, so it is never wrapped. */
  private static isNegativeLiteral(opts: {
    typescript: TTypeScript;
    node: ts.Expression;
  }): boolean {
    const { typescript, node } = opts;

    return (
      typescript.isPrefixUnaryExpression(node) &&
      node.operator === typescript.SyntaxKind.MinusToken &&
      typescript.isNumericLiteral(node.operand)
    );
  }

  private static readonly IGNIS_FILES = new Map<string, boolean>();

  /** Whether the file belongs to an IGNIS package: the nearest package.json that has a name says, else where it is installed. */
  private static isIgnisFile(opts: { fileName: string }): boolean {
    const { fileName } = opts;
    const known = QuantityOptionsCodemod.IGNIS_FILES.get(fileName);

    if (known !== undefined) {
      return known;
    }

    let directory = dirname(fileName);
    let answer = IGNIS_INSTALLED.test(fileName);

    for (;;) {
      const manifest = join(directory, 'package.json');
      const name = existsSync(manifest) ? QuantityOptionsCodemod.nameOf({ manifest }) : undefined;

      if (name !== undefined) {
        answer = IGNIS_PACKAGE_NAMES.has(name);
        break;
      }

      const parent = dirname(directory);

      if (parent === directory) {
        break;
      }

      directory = parent;
    }

    QuantityOptionsCodemod.IGNIS_FILES.set(fileName, answer);

    return answer;
  }

  /** The name a package.json carries, or undefined when it has none or is not JSON. */
  private static nameOf(opts: { manifest: string }): string | undefined {
    try {
      const parsed: unknown = JSON.parse(readFileSync(opts.manifest, 'utf8'));

      return typeof parsed === 'object' &&
        parsed !== null &&
        'name' in parsed &&
        typeof parsed.name === 'string'
        ? parsed.name
        : undefined;
      // eslint-disable-next-line @venizia/no-silent-catch -- a package.json that is not JSON has no name to read; the parse error text is not the user's to act on
    } catch {
      return undefined;
    }
  }

  /** Whether every declaration of the symbol is in an IGNIS package. */
  private static isIgnisSymbol(opts: { symbol: ts.Symbol }): boolean {
    const declarations = opts.symbol.declarations ?? [];

    return (
      declarations.length > 0 &&
      declarations.every((declaration) => {
        return QuantityOptionsCodemod.isIgnisFile({
          fileName: declaration.getSourceFile().fileName,
        });
      })
    );
  }

  /** Whether the symbol is declared `key?: never`. */
  private static isRetired(opts: { typescript: TTypeScript; symbol: ts.Symbol }): boolean {
    const { typescript, symbol } = opts;

    return (symbol.declarations ?? []).some((declaration) => {
      return QuantityOptionsCodemod.isNeverDeclaration({ typescript, declaration });
    });
  }

  /** The edit that brings the units in: into the braces of an import from the common entry, else one new import after the last. */
  private static importEdit(opts: {
    typescript: TTypeScript;
    sourceFile: ts.SourceFile;
    specifiers: string[];
  }): IEdit {
    const { typescript, sourceFile, specifiers } = opts;
    const declarations = sourceFile.statements.filter(typescript.isImportDeclaration);
    const host = declarations.find((declaration) => {
      const named = declaration.importClause?.namedBindings;

      return (
        declaration.importClause?.phaseModifier !== typescript.SyntaxKind.TypeKeyword &&
        named !== undefined &&
        typescript.isNamedImports(named) &&
        named.elements.length > 0 &&
        typescript.isStringLiteral(declaration.moduleSpecifier) &&
        declaration.moduleSpecifier.text === UNIT_IMPORT_MODULE
      );
    });
    const hostNamed = host?.importClause?.namedBindings;

    if (hostNamed && typescript.isNamedImports(hostNamed)) {
      const last = hostNamed.elements[hostNamed.elements.length - 1];

      return { start: last.end, end: last.end, text: `, ${specifiers.join(', ')}` };
    }

    const lastImport = declarations[declarations.length - 1];
    const text = `import { ${specifiers.join(', ')} } from '${UNIT_IMPORT_MODULE}';`;

    if (lastImport) {
      return { start: lastImport.end, end: lastImport.end, text: `\n${text}` };
    }

    // No import yet: the first statement that is not a directive ('use client'), so a shebang, a triple-slash line and a directive stay first.
    const first = sourceFile.statements.find((statement) => {
      return !(
        typescript.isExpressionStatement(statement) &&
        typescript.isStringLiteral(statement.expression)
      );
    });

    return first
      ? { start: first.getStart(sourceFile), end: first.getStart(sourceFile), text: `${text}\n\n` }
      : { start: sourceFile.end, end: sourceFile.end, text: `\n${text}\n` };
  }

  /**
   * Rewrites the old option shapes of one file. A property is read from the type its object literal is checked against,
   * so a key of your own with the same name is left alone.
   */
  static rewrite(opts: {
    typescript: TTypeScript;
    source: string;
    program: { sourceFile: ts.SourceFile; checker: ts.TypeChecker };
  }): IQuantityOptionsResult {
    const { typescript, source, program } = opts;
    const { sourceFile, checker } = program;
    const manual: IQuantityOptionsResult['manual'] = [];
    const edits: IEdit[] = [];
    const names = new Map<string, { local: string; isImported: boolean }>();
    const used = new Set<string>();

    const list = (node: ts.Node, reason: string): void => {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      manual.push({ line: line + 1, reason });
    };

    /** The text of a node with the edits already made inside it applied, so an outer edit holds the inner ones. */
    const render = (node: ts.Node): string => {
      const start = node.getStart(sourceFile);
      const inner = edits
        .filter((edit) => {
          return edit.start >= start && edit.end <= node.end;
        })
        .sort((a, b) => {
          return b.start - a.start;
        });
      let text = source.slice(start, node.end);

      for (const edit of inner) {
        text = text.slice(0, edit.start - start) + edit.text + text.slice(edit.end - start);
      }

      return text;
    };

    const place = (edit: IEdit): void => {
      for (let index = edits.length - 1; index >= 0; index -= 1) {
        if (edits[index].start >= edit.start && edits[index].end <= edit.end) {
          edits.splice(index, 1);
        }
      }

      edits.push(edit);
    };

    const wrapped = (wrapOpts: { expression: ts.Expression; unit: IQuantityUnit }): string => {
      const { expression, unit } = wrapOpts;
      let name = names.get(unit.owner);

      used.add(unit.owner);

      if (!name) {
        name = ImportName.resolve({
          typescript,
          sourceFile,
          name: unit.owner,
          modules: UNIT_MODULES,
        });
        names.set(unit.owner, name);
      }

      return `{ value: ${render(expression)}, unit: ${name.local}.${unit.member} }`;
    };

    let rewritten = 0;

    const nameOf = (property: ts.ObjectLiteralElementLike): string | undefined => {
      const { name } = property;

      return name && (typescript.isIdentifier(name) || typescript.isStringLiteral(name))
        ? name.text
        : undefined;
    };

    /** The rename of a key: only its name is replaced, so a comment between the key and the value stays. */
    const renameKey = (opts2: { property: TProperty; newKey: string }): void => {
      const { property, newKey } = opts2;

      if (typescript.isShorthandPropertyAssignment(property)) {
        place({
          start: property.getStart(sourceFile),
          end: property.end,
          text: `${newKey}: ${property.name.text}`,
        });

        return;
      }

      place({ start: property.name.getStart(sourceFile), end: property.name.end, text: newKey });
    };

    const rewriteRetired = (retiredOpts: {
      property: TProperty;
      expression: ts.Expression;
      owner: ts.Type;
      key: string;
    }): void => {
      const { property, expression, owner, key } = retiredOpts;
      const row = QuantityOptionTable.RENAMED.find((candidate) => {
        return candidate.oldKey === key && owner.getProperty(candidate.newKey) !== undefined;
      });

      if (!row) {
        list(
          property,
          `"${key}" is an old option name the codemod has no row for: rename it by hand (give the new key a { value, unit } only if the new option is a quantity)`,
        );

        return;
      }

      if (row.isFunction) {
        list(
          property,
          `"${key}" is now "${row.newKey}" and its function returns a { value, unit }: change both by hand`,
        );

        return;
      }

      const collides = property.parent.properties.some((other) => {
        const otherName = nameOf(other);

        return (
          other !== property &&
          otherName !== undefined &&
          (otherName === row.newKey ||
            QuantityOptionTable.RENAMED.some((candidate) => {
              return candidate.oldKey === otherName && candidate.newKey === row.newKey;
            }))
        );
      });

      if (collides) {
        list(
          property,
          `"${key}" is now "${row.newKey}", which this object already has (or has under another old name): merge them by hand`,
        );

        return;
      }

      const { unit } = row;

      if (!unit) {
        renameKey({ property, newKey: row.newKey });
        rewritten += 1;

        return;
      }

      const newSymbol = owner.getProperty(row.newKey);
      const newType = newSymbol
        ? checker.getTypeOfSymbolAtLocation(newSymbol, property)
        : undefined;

      if (
        !newType ||
        QuantityOptionsCodemod.literalOf({
          typescript,
          checker,
          type: newType,
          location: property,
        }) !== unit.kind
      ) {
        list(
          property,
          `"${key}" is now "${row.newKey}", which does not take a ${unit.owner === QuantityUnits.BYTE.owner ? 'size' : 'duration'} here: change it by hand`,
        );

        return;
      }

      if (row.isList) {
        const elements = typescript.isArrayLiteralExpression(expression) ? expression.elements : [];
        const isPlain =
          elements.length > 0 &&
          elements.every((element) => {
            return (
              !typescript.isSpreadElement(element) &&
              !QuantityOptionsCodemod.isNegativeLiteral({ typescript, node: element }) &&
              QuantityOptionsCodemod.isPlainNumber({
                typescript,
                type: checker.getTypeAtLocation(element),
              })
            );
          });

        if (!isPlain) {
          list(
            property,
            `"${key}" is now "${row.newKey}", a list of { value, unit }: its entries are not all plain numbers (a negative number is an error now), change them by hand`,
          );

          return;
        }

        renameKey({ property, newKey: row.newKey });

        for (const element of elements) {
          place({
            start: element.getStart(sourceFile),
            end: element.end,
            text: wrapped({ expression: element, unit }),
          });
        }

        rewritten += 1;

        return;
      }

      if (QuantityOptionsCodemod.isNegativeLiteral({ typescript, node: expression })) {
        list(
          property,
          `"${key}" is now "${row.newKey}": a negative number used to mean no limit or no delay and is an error now, decide what you meant`,
        );

        return;
      }

      if (
        !QuantityOptionsCodemod.isPlainNumber({
          typescript,
          type: checker.getTypeAtLocation(expression),
        })
      ) {
        list(
          property,
          `"${key}" is now "${row.newKey}": its value is not a plain number (it can be undefined), wrap it by hand as { value, unit: ${unit.owner}.${unit.member} }`,
        );

        return;
      }

      if (typescript.isShorthandPropertyAssignment(property)) {
        place({
          start: property.getStart(sourceFile),
          end: property.end,
          text: `${row.newKey}: ${wrapped({ expression, unit })}`,
        });
      } else {
        renameKey({ property, newKey: row.newKey });
        place({
          start: expression.getStart(sourceFile),
          end: expression.end,
          text: wrapped({ expression, unit }),
        });
      }

      rewritten += 1;
    };

    const rewriteKept = (keptOpts: {
      property: TProperty;
      expression: ts.Expression;
      owner: ts.Type;
      symbol: ts.Symbol;
      key: string;
    }): void => {
      const { property, expression, owner, symbol, key } = keptOpts;
      const propertyType = checker.getTypeOfSymbolAtLocation(symbol, property);
      const literal = QuantityOptionsCodemod.literalOf({
        typescript,
        checker,
        type: propertyType,
        location: property,
      });
      const acceptsNumber = QuantityOptionsCodemod.members({ type: propertyType }).some(
        (member) => {
          return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
        },
      );
      const valueType = checker.getTypeAtLocation(expression);
      const mayBeNumber = QuantityOptionsCodemod.members({ type: valueType }).some((member) => {
        return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
      });

      if (literal === undefined || acceptsNumber) {
        return;
      }

      // A list renamed by hand (`schedule: [100, 200]`): its entries are the numbers, in a unit the code does not show.
      if (
        typescript.isArrayLiteralExpression(expression) &&
        expression.elements.some((element) => {
          return QuantityOptionsCodemod.members({ type: checker.getTypeAtLocation(element) }).some(
            (member) => {
              return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
            },
          );
        })
      ) {
        list(
          property,
          `"${key}" now takes a list of { value, unit }: its entries are numbers, wrap each by hand`,
        );

        return;
      }

      if (!mayBeNumber) {
        return;
      }

      // A key renamed by hand keeps the number of the old key, so the old key's unit is the unit; two old keys of
      // different units leave it unknown.
      const renamedFrom = QuantityOptionTable.RENAMED.filter((row) => {
        const oldSymbol = owner.getProperty(row.oldKey);

        return (
          row.newKey === key &&
          oldSymbol !== undefined &&
          QuantityOptionsCodemod.isRetired({ typescript, symbol: oldSymbol })
        );
      });
      const renamedUnits = new Set(
        renamedFrom.flatMap((row) => {
          return row.unit ? [row.unit] : [];
        }),
      );

      if (renamedUnits.size > 1) {
        list(
          property,
          `"${key}" replaces old keys of different units (${renamedFrom
            .map((row) => {
              return row.oldKey;
            })
            .join(', ')}): the unit of this number is not in the code, wrap it by hand`,
        );

        return;
      }

      if (QuantityOptionsCodemod.isNegativeLiteral({ typescript, node: expression })) {
        list(
          property,
          `"${key}" now takes a { value, unit }: a negative number is an error now, decide what you meant`,
        );

        return;
      }

      if (!QuantityOptionsCodemod.isPlainNumber({ typescript, type: valueType })) {
        list(
          property,
          `"${key}" now takes a { value, unit }: its value can be undefined, wrap it by hand`,
        );

        return;
      }

      const [renamedUnit] = renamedUnits;
      const unit = renamedUnit ?? QuantityOptionTable.KEPT.get(key);

      if (!unit || unit.kind !== literal) {
        list(
          property,
          `"${key}" now takes a { value, unit } and its number had no one unit in IGNIS: write the unit by hand`,
        );

        return;
      }

      if (
        typescript.isShorthandPropertyAssignment(property) ||
        !QuantityOptionsCodemod.isNumberLiteral({ typescript, node: expression })
      ) {
        list(
          property,
          `"${key}" now takes a { value, unit }: the unit of this number is not in the code, wrap it by hand (${unit.owner}.${unit.member} before)`,
        );

        return;
      }

      place({
        start: expression.getStart(sourceFile),
        end: expression.end,
        text: wrapped({ expression, unit }),
      });
      rewritten += 1;
    };

    const visitProperty = (visitOpts: {
      property: ts.ObjectLiteralElementLike;
      context: ts.Type;
    }): void => {
      const { property, context } = visitOpts;
      const key = nameOf(property);

      if (key === undefined) {
        return;
      }

      const expression = typescript.isShorthandPropertyAssignment(property)
        ? property.name
        : typescript.isPropertyAssignment(property)
          ? property.initializer
          : undefined;
      const holders = QuantityOptionsCodemod.members({
        type: checker.getNonNullableType(context),
      }).flatMap((owner) => {
        const symbol = owner.getProperty(key);

        return symbol ? [{ owner, symbol }] : [];
      });

      // One type of the project among the candidates, or no type at all with the key: not ours to read.
      if (
        holders.length === 0 ||
        holders.some(({ symbol }) => {
          return !QuantityOptionsCodemod.isIgnisSymbol({ symbol });
        })
      ) {
        return;
      }

      const [carrier] = holders;
      const isRetired = holders.some(({ symbol }) => {
        return QuantityOptionsCodemod.isRetired({ typescript, symbol });
      });

      if (
        !expression ||
        !(
          typescript.isPropertyAssignment(property) ||
          typescript.isShorthandPropertyAssignment(property)
        )
      ) {
        if (isRetired) {
          list(
            property,
            `"${key}" is an old option name: rename the method or accessor by hand (give the new key a { value, unit } only if the new option is a quantity)`,
          );
        }

        return;
      }

      if (holders.length > 1) {
        const takesQuantity = holders.some(({ symbol }) => {
          return (
            QuantityOptionsCodemod.literalOf({
              typescript,
              checker,
              type: checker.getTypeOfSymbolAtLocation(symbol, property),
              location: property,
            }) !== undefined
          );
        });
        const takesNumber = holders.some(({ symbol }) => {
          return QuantityOptionsCodemod.members({
            type: checker.getTypeOfSymbolAtLocation(symbol, property),
          }).some((member) => {
            return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
          });
        });
        const mayBeNumber = QuantityOptionsCodemod.members({
          type: checker.getTypeAtLocation(expression),
        }).some((member) => {
          return (member.flags & typescript.TypeFlags.NumberLike) !== 0;
        });

        if ((isRetired || takesQuantity) && !takesNumber && mayBeNumber) {
          list(
            property,
            `"${key}" is checked against more than one IGNIS option type here: narrow the object, or change it by hand`,
          );
        }

        return;
      }

      if (isRetired) {
        rewriteRetired({ property, expression, owner: carrier.owner, key });

        return;
      }

      rewriteKept({ property, expression, owner: carrier.owner, symbol: carrier.symbol, key });
    };

    const visit = (node: ts.Node): void => {
      typescript.forEachChild(node, visit);

      if (!typescript.isObjectLiteralExpression(node)) {
        return;
      }

      const context = checker.getContextualType(node);

      if (!context) {
        return;
      }

      for (const property of node.properties) {
        visitProperty({ property, context });
      }
    };

    visit(sourceFile);

    const missing = [...names]
      .filter(([owner, name]) => {
        return used.has(owner) && !name.isImported;
      })
      .map(([owner, name]) => {
        return ImportName.specifierOf({ name: owner, local: name.local });
      })
      .sort();

    if (missing.length > 0) {
      edits.push(
        QuantityOptionsCodemod.importEdit({ typescript, sourceFile, specifiers: missing }),
      );
    }

    let output = source;

    const ordered = edits.sort((a, b) => {
      return b.start - a.start || b.end - a.end;
    });

    for (const edit of ordered) {
      output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    }

    return { output, changed: output !== source, rewritten, manual };
  }
}

/** `devz codemod quantity-options [paths...]`: the duration and size options of IGNIS, from the old shape to { value, unit }. */
export class QuantityOptionsCommand {
  static readonly USAGE = USAGE;

  static async run(opts: { root: string; args: string[] }): Promise<number> {
    const { root, args } = opts;

    if (
      args.includes(QuantityOptionsFlags.HELP) ||
      args.includes(QuantityOptionsFlags.HELP_SHORT)
    ) {
      CLIOutput.log(USAGE);

      return 0;
    }

    const flags = args.filter((argument) => {
      return argument.startsWith('-');
    });
    const paths = args.filter((argument) => {
      return !argument.startsWith('-');
    });
    const unknown = flags.filter((flag) => {
      return !QuantityOptionsFlags.isValid(flag);
    });

    if (unknown.length > 0) {
      const names = unknown
        .map((flag) => {
          return `"${flag}"`;
        })
        .join(', ');

      CLIOutput.error(`devz codemod: unknown option ${names}\n${USAGE}`);

      return USAGE_ERROR_CODE;
    }

    const isWrite = flags.includes(QuantityOptionsFlags.WRITE);
    const isCheck = flags.includes(QuantityOptionsFlags.CHECK);

    if (isWrite && isCheck) {
      CLIOutput.error(
        `devz codemod: ${QuantityOptionsFlags.WRITE} and ${QuantityOptionsFlags.CHECK} contradict each other\n${USAGE}`,
      );

      return USAGE_ERROR_CODE;
    }

    const refusal = CodemodFile.refusal({
      command: 'quantity-options',
      isWrite,
      isAll: flags.includes(QuantityOptionsFlags.ALL),
      paths,
    });

    if (refusal) {
      CLIOutput.error(`${refusal}\n${USAGE}`);

      return USAGE_ERROR_CODE;
    }

    let typescript: TTypeScript;

    try {
      const loaded = await import('typescript');
      typescript = loaded.default;
      // eslint-disable-next-line @venizia/no-silent-catch -- the import failure text is not the user's to act on; the message names the package to install
    } catch {
      CLIOutput.error('devz codemod: the "typescript" package is required to read your sources');

      return 1;
    }

    const targets = (paths.length > 0 ? paths : ['.']).map((path) => {
      return resolve(root, path);
    });
    const collected = targets.map((target) => {
      return CodemodFile.collect({ target });
    });
    const program = BindingKeysCommand.createProgram({
      typescript,
      root,
      files: collected.flat(),
    });
    const checker = program.getTypeChecker();
    let changedCount = 0;
    let rewrittenCount = 0;
    let manualCount = 0;
    let refusedCount = 0;

    const indexedTargets = targets.entries();
    const seen = new Set<string>();

    for (const [index, target] of indexedTargets) {
      const files = collected[index];
      const dirty = isWrite ? CodemodFile.dirty({ target }) : undefined;

      if (files.length === 0 && paths.length > 0) {
        CLIOutput.warn(
          `devz codemod: no source files under "${relative(root, target) || target}" (git ignores the path, or it holds none): nothing was read`,
        );
      }

      for (const file of files) {
        const sourceFile = program.getSourceFile(file);

        // A file under two of the paths is read once: the program holds its text as it was before any write.
        if (sourceFile === undefined || seen.has(file)) {
          continue;
        }

        seen.add(file);

        // The program's text has no byte order mark, so the offsets of its tree fit only that text.
        const source = sourceFile.text;
        const hasMark = readFileSync(file, 'utf8').startsWith(BYTE_ORDER_MARK);

        const result = QuantityOptionsCodemod.rewrite({
          typescript,
          source,
          program: { sourceFile, checker },
        });
        const shown = relative(root, file).split('\\').join('/') || file;

        for (const item of result.manual) {
          manualCount += 1;
          CLIOutput.warn(`manual  ${shown}:${item.line}  ${item.reason}`);
        }

        if (!result.changed) {
          continue;
        }

        if (dirty?.has(file)) {
          refusedCount += 1;
          CLIOutput.warn(
            `refused  ${shown}  has local changes (commit, stash or "git add" them, then run again)`,
          );
          continue;
        }

        changedCount += 1;
        rewrittenCount += result.rewritten;
        CLIOutput.log(
          `${isWrite ? 'changed' : 'would change'}  ${shown}  (${result.rewritten} option(s))`,
        );

        if (isWrite) {
          writeFileSync(file, hasMark ? `${BYTE_ORDER_MARK}${result.output}` : result.output);
        }
      }
    }

    const verb = isWrite ? 'changed' : 'would change';
    const rewrote = isWrite ? 'rewritten' : 'would be rewritten';

    CLIOutput.log(
      `devz codemod quantity-options: ${changedCount} file(s) ${verb}, ${rewrittenCount} option(s) ${rewrote}, ${manualCount} manual` +
        (refusedCount > 0 ? `, ${refusedCount} refused` : ''),
    );

    if (!isWrite && changedCount > 0) {
      CLIOutput.log(
        `Nothing was written. Run again with ${QuantityOptionsFlags.WRITE} to apply, then run your typecheck and tests.`,
      );
    }

    if (isWrite && refusedCount > 0) {
      return 1;
    }

    return isCheck && (changedCount > 0 || manualCount > 0) ? 1 : 0;
  }
}
