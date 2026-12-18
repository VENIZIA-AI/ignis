import { FilterKey } from '@venizia/ignis-filter';
import { getError, Parser } from '@venizia/ignis-helpers/core';
import {
  QueryOperators,
  RepositoryErrorCodes,
  ScopeFilterMissingBehaviors,
  ScopeFilters,
  ScopeOperations,
  ScopeWriteGuards,
} from '@venizia/ignis-kernel';
import type {
  IModelAccessSettings,
  TModelAccessSettings,
  TScopeOperation,
  TWhere,
} from '@venizia/ignis-kernel';
import { HTTP } from '@venizia/ignis-helpers/common';
import { ScopeFilterDenial, ScopeResolution } from './resolution.ts';
import { ScopeJSONKey } from './write-json.ts';
import type { TScopeJSONRead } from './write-json.ts';

type TScalar = string | number | bigint | boolean | Date | null;

/** One column's allowed values: the normalised form (so `1` and `'1'` and equal dates compare equal) and the value as written, which `assign` stamps. */
type TAllowed = Map<string | null, TScalar>;

/** The allowed values per scope column. */
type TConstraints = Map<string, TAllowed>;

type TExtraction =
  | { isVerifiable: true; constraints: TConstraints }
  | { isVerifiable: false; reason: string };

/** What the scope becomes for a write: a `where`, no row at all, or a shape that cannot be narrowed. */
type TNarrowed =
  | { outcome: 'where'; where: TWhere }
  | { outcome: 'none' }
  | { outcome: 'unverifiable'; reason: string };

const WRITE_DENIED_STATUS = HTTP.ResultCodes.RS_4.Forbidden;

const isScalar = (value: unknown): value is TScalar => {
  return (
    value === null ||
    value instanceof Date ||
    ['string', 'number', 'bigint', 'boolean'].includes(typeof value)
  );
};

const normalise = (value: TScalar): string | null => {
  if (value === null) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : String(value);
};

const intersect = (opts: { left: TAllowed; right: TAllowed }): TAllowed => {
  return new Map(
    [...opts.left].filter(([key]) => {
      return opts.right.has(key);
    }),
  );
};

const allowing = (values: ReadonlyArray<TScalar>): TAllowed => {
  return new Map(
    values.map((value) => {
      return [normalise(value), value];
    }),
  );
};

/**
 * The write side of `@model` settings.access. The resolved scope is a `where`; the guard reads
 * from it the columns it constrains and the values it allows, and holds every written row to them.
 *
 * Only shapes that can be checked are read: a column equal to a scalar or `null`, `{ eq }`, `{ inq }`
 * (or `in`), an array, `and` of those, and an `or` whose branches all constrain the same column. Anything
 * else - an `or` over several columns, ranges, `like`, a path deeper than one member - makes
 * the scope unverifiable, and the write is refused with its own message instead of being skipped.
 */
export class ScopeWriteGuard {
  static extractConstraints(opts: { where: TWhere }): TExtraction {
    const constraints: TConstraints = new Map();
    const reason = ScopeWriteGuard.collect({
      where: opts.where,
      constraints,
    });

    return reason === undefined
      ? { isVerifiable: true, constraints }
      : { isVerifiable: false, reason };
  }

  /** Adds the constraints of every member of an 'and' list; returns the reason one cannot be verified, if any. */
  private static collectParts(opts: {
    parts: Array<unknown>;
    constraints: TConstraints;
  }): string | undefined {
    const { parts, constraints } = opts;

    for (const part of parts) {
      if (!Parser.isRecord(part)) {
        return "an 'and' member is not an object";
      }

      const reason = ScopeWriteGuard.collect({
        where: part,
        constraints,
      });

      if (reason !== undefined) {
        return reason;
      }
    }

    return undefined;
  }

  /** Adds the where's constraints to `constraints`; returns the reason it cannot be verified, if any. */
  private static collect(opts: {
    where: Record<string, unknown>;
    constraints: TConstraints;
  }): string | undefined {
    const { where, constraints } = opts;

    const entries = Object.entries(where);

    for (const [key, value] of entries) {
      if (key === 'and') {
        if (!Array.isArray(value)) {
          return "'and' is not a list";
        }

        const reason = ScopeWriteGuard.collectParts({ parts: value, constraints });

        if (reason !== undefined) {
          return reason;
        }

        continue;
      }

      if (key === 'or') {
        const union = ScopeWriteGuard.unionOfBranches({ branches: value });

        if (typeof union === 'string') {
          return union;
        }

        const existing = constraints.get(union.column);
        constraints.set(
          union.column,
          existing ? intersect({ left: existing, right: union.allowed }) : union.allowed,
        );
        continue;
      }

      const named = ScopeWriteGuard.constraintKey({ key });

      if ('reason' in named) {
        return named.reason;
      }

      const allowed = ScopeWriteGuard.allowedValues({ value });

      if (typeof allowed === 'string') {
        return `column '${key}': ${allowed}`;
      }

      const existing = constraints.get(named.constraint);
      constraints.set(
        named.constraint,
        existing ? intersect({ left: existing, right: allowed }) : allowed,
      );
    }

    return undefined;
  }

  /**
   * An `or` is checkable only when every branch constrains the same single column with a scalar,
   * `null`, `eq`, `in` or `inq`: the allowed values are then the union of the branches. This is the
   * shared-rows scope, `{ or: [{ merchantId: { in: ids } }, { merchantId: null }] }`. Any other `or`
   * (several columns, ranges, nested `and` or `or`) cannot be checked.
   */
  private static unionOfBranches(opts: {
    branches: unknown;
  }): { column: string; allowed: TAllowed } | string {
    const { branches } = opts;

    if (!Array.isArray(branches) || branches.length === 0) {
      return "'or' is not a list";
    }

    let column: string | undefined;
    const allowed: TAllowed = new Map();

    for (const branch of branches) {
      const entries = Parser.isRecord(branch) ? Object.entries(branch) : [];

      if (entries.length !== 1) {
        return "an 'or' branch with several conditions cannot be checked on a write";
      }

      const [key, value] = entries[0];

      if (key === 'and' || key === 'or') {
        return `an 'or' branch over '${key}' cannot be checked on a write`;
      }

      const named = ScopeWriteGuard.constraintKey({ key });

      if ('reason' in named) {
        return `an 'or' branch over '${key}' cannot be checked on a write | ${named.reason}`;
      }

      if (column !== undefined && column !== named.constraint) {
        return "an 'or' over different columns cannot be checked on a write";
      }

      column = named.constraint;
      const values = ScopeWriteGuard.allowedValues({ value });

      if (typeof values === 'string') {
        return `column '${key}': ${values}`;
      }

      values.forEach((entry, normalised) => {
        return allowed.set(normalised, entry);
      });
    }

    if (column === undefined) {
      return "an 'or' that names no column cannot be checked on a write";
    }

    return { column, allowed };
  }

  /**
   * The key a constraint is held under: the column, or for a member of a JSON column the one canonical spelling (`metadata.merchantId`
   * for `metadata[merchantId]` too). A path the guard cannot hold a payload to is a reason, and the write is refused.
   */
  private static constraintKey(opts: { key: string }): { constraint: string } | { reason: string } {
    const { key } = opts;

    if (!FilterKey.isJSONPath({ key })) {
      return { constraint: key };
    }

    const parsed = ScopeJSONKey.parse({ key });

    return 'reason' in parsed ? parsed : { constraint: ScopeJSONKey.canonical(parsed) };
  }

  /** The values one column's condition allows, or a string naming why it cannot be checked. */
  private static allowedValues(opts: { value: unknown }): TAllowed | string {
    const { value } = opts;

    if (isScalar(value)) {
      return allowing([value]);
    }

    if (Array.isArray(value)) {
      return value.every(isScalar) ? allowing(value) : 'a list with a non-scalar entry';
    }

    if (!Parser.isRecord(value)) {
      return 'an unsupported condition';
    }

    const operators = Object.keys(value);

    if (operators.length !== 1) {
      return `a condition with ${operators.length} operators cannot be checked on a write`;
    }

    const [operator] = operators;
    const operand = value[operator];

    if (operator === QueryOperators.EQ && isScalar(operand)) {
      return allowing([operand]);
    }

    if (
      (operator === QueryOperators.INQ || operator === QueryOperators.IN) &&
      Array.isArray(operand)
    ) {
      return operand.every(isScalar) ? allowing(operand) : 'a list with a non-scalar entry';
    }

    return `the operator '${operator}' cannot be checked on a write`;
  }

  /**
   * The scope as a MUTATION `where` (update, delete, soft delete, restore). A scope with a `null`
   * branch - `{ or: [{ merchantId: { in: ids } }, { merchantId: null }] }` - lets the caller READ the
   * shared rows. Changing or deleting one is the same permission as creating one, `write.sharedRows`,
   * so without it the `null` branch is removed and only the caller's own rows match. With
   * `sharedRows` the scope is returned as it is.
   *
   * Only the shapes the write guard can read are narrowed. Any other shape cannot be shown to exclude
   * the shared rows, so the mutation is refused, as an update with a payload already is.
   */
  static mutationWhere(opts: {
    settings: TModelAccessSettings;
    model: string;
    operation: TScopeOperation;
    scopeWhere: TWhere;
  }): TWhere {
    const { settings, model, operation, scopeWhere } = opts;

    ScopeWriteGuard.assertWrite({ model, operation });

    // Checked with `sharedRows` too: it lets the null branch through, not a shape the guard cannot read.
    const narrowed = ScopeWriteGuard.withoutShared({ where: scopeWhere });

    if (narrowed.outcome === 'unverifiable') {
      throw ScopeWriteGuard.denied({
        model,
        operation,
        detail: `the resolved scope cannot be verified on a write | ${narrowed.reason}`,
      });
    }

    if (settings.write?.sharedRows === true) {
      return scopeWhere;
    }

    return narrowed.outcome === 'none' ? ScopeFilterDenial.where() : narrowed.where;
  }

  /** The branches of an 'and' or an 'or', each narrowed on its own: the ones that stay, or the outcome that settles the whole list. */
  private static narrowBranches(opts: {
    key: string;
    branches: Array<unknown>;
  }): TNarrowed | { outcome: 'kept'; kept: TWhere[] } {
    const { key, branches } = opts;
    const kept: TWhere[] = [];

    for (const part of branches) {
      const narrowed = ScopeWriteGuard.withoutShared({
        where: Parser.isPlainRecord(part) ? part : {},
      });

      if (narrowed.outcome === 'unverifiable') {
        return narrowed;
      }

      if (narrowed.outcome === 'none') {
        // One impossible 'and' part makes the whole 'and' impossible; an impossible 'or' branch just drops out.
        if (key === 'and') {
          return narrowed;
        }

        continue;
      }

      kept.push(narrowed.where);
    }

    if (key === 'or' && kept.length === 0) {
      return { outcome: 'none' };
    }

    return { outcome: 'kept', kept };
  }

  /** `where` with every `null` the scope allows removed; `none` when nothing but `null` was allowed. */
  private static withoutShared(opts: { where: TWhere }): TNarrowed {
    const result: TWhere = {};

    const entries = Object.entries(opts.where);

    for (const [key, value] of entries) {
      if (key === 'and' || key === 'or') {
        if (!Array.isArray(value) || (key === 'or' && value.length === 0)) {
          return { outcome: 'unverifiable', reason: `'${key}' is not a list` };
        }

        // An 'or' is read only when every branch constrains the same column, as the guard reads it: a branch over another column
        // could match a shared row without a null in sight.
        const union =
          key === 'or' ? ScopeWriteGuard.unionOfBranches({ branches: value }) : undefined;

        if (typeof union === 'string') {
          return { outcome: 'unverifiable', reason: union };
        }

        const narrowedBranches = ScopeWriteGuard.narrowBranches({ key, branches: value });

        if (narrowedBranches.outcome !== 'kept') {
          return narrowedBranches;
        }

        result[key] = narrowedBranches.kept;
        continue;
      }

      // The key stays as written: the mutation `where` is built from it by the same dialect as a read, so a JSON member is compared the way a read compares it.
      const named = ScopeWriteGuard.constraintKey({ key });

      if ('reason' in named) {
        return { outcome: 'unverifiable', reason: named.reason };
      }

      const narrowed = ScopeWriteGuard.conditionWithoutNull({ value });

      if (narrowed.outcome !== 'condition') {
        return narrowed.outcome === 'none'
          ? { outcome: 'none' }
          : { outcome: 'unverifiable', reason: `column '${key}': ${narrowed.reason}` };
      }

      result[key] = narrowed.value;
    }

    return { outcome: 'where', where: result };
  }

  /** One column's condition without its `null` values, reading the same shapes `allowedValues` reads. */
  private static conditionWithoutNull(opts: {
    value: unknown;
  }):
    | { outcome: 'condition'; value: unknown }
    | { outcome: 'none' }
    | { outcome: 'unverifiable'; reason: string } {
    const { value } = opts;

    const list = (entries: unknown[]) => {
      if (!entries.every(isScalar)) {
        return { outcome: 'unverifiable' as const, reason: 'a list with a non-scalar entry' };
      }

      const kept = entries.filter((entry) => {
        return entry !== null;
      });

      return kept.length === 0
        ? { outcome: 'none' as const }
        : { outcome: 'condition' as const, value: kept };
    };

    if (isScalar(value)) {
      return value === null ? { outcome: 'none' } : { outcome: 'condition', value };
    }

    if (Array.isArray(value)) {
      return list(value);
    }

    if (!Parser.isPlainRecord(value)) {
      return { outcome: 'unverifiable', reason: 'an unsupported condition' };
    }

    const operators = Object.keys(value);

    if (operators.length !== 1) {
      return {
        outcome: 'unverifiable',
        reason: `a condition with ${operators.length} operators cannot be checked on a write`,
      };
    }

    const [operator] = operators;
    const operand = value[operator];

    if (operator === QueryOperators.EQ && isScalar(operand)) {
      return operand === null ? { outcome: 'none' } : { outcome: 'condition', value };
    }

    if (
      (operator === QueryOperators.INQ || operator === QueryOperators.IN) &&
      Array.isArray(operand)
    ) {
      const narrowed = list(operand);

      return narrowed.outcome === 'condition'
        ? { outcome: 'condition', value: { [operator]: narrowed.value } }
        : narrowed;
    }

    return {
      outcome: 'unverifiable',
      reason: `the operator '${operator}' cannot be checked on a write`,
    };
  }

  /**
   * Holds `rows` to the scope `settings.resolve()` returns now. Returns the rows to write: the same
   * objects when nothing changes, copies with the scope columns filled in for `assign`. Throws, and
   * so writes nothing, when any row is outside the scope.
   */
  static apply<Row extends Record<string, unknown>>(opts: {
    settings: IModelAccessSettings;
    model: string;
    rows: Row[];
    operation: TScopeOperation;
  }): Row[] {
    const { settings, model, rows, operation } = opts;

    ScopeWriteGuard.assertWrite({ model, operation });

    const scope = ScopeResolution.resolve({ settings, operation });

    if (scope === ScopeFilters.UNRESTRICTED) {
      return rows;
    }

    if (scope === null || scope === undefined) {
      // An update with no scope is already refused where its rows are chosen (`applyScopeFilter`), under `deny`; the
      // guard adds nothing there. A create chooses no rows, so an unresolved scope is refused here.
      if (
        settings.onMissing === ScopeFilterMissingBehaviors.ALLOW ||
        operation !== ScopeOperations.CREATE
      ) {
        return rows;
      }

      throw ScopeWriteGuard.denied({
        model,
        operation,
        detail: 'no scope could be resolved for this caller',
      });
    }

    const extraction = ScopeWriteGuard.extractConstraints({ where: scope });

    if (!extraction.isVerifiable) {
      throw ScopeWriteGuard.denied({
        model,
        operation,
        detail: `the resolved scope cannot be verified on a write | ${extraction.reason}`,
      });
    }

    const { constraints } = extraction;
    const declared = settings.columns;

    if (declared) {
      // A member of a JSON column is declared by its column.
      const undeclared = [...constraints.keys()].find((constraint) => {
        return !declared.includes(ScopeJSONKey.split({ constraint })?.column ?? constraint);
      });

      if (undeclared !== undefined) {
        throw ScopeWriteGuard.denied({
          model,
          operation,
          detail: `the resolved scope constrains column '${ScopeJSONKey.split({ constraint: undeclared })?.column ?? undeclared}', which access.columns does not declare`,
        });
      }
    }

    const isAssign =
      settings.write?.mode === ScopeWriteGuards.ASSIGN && operation === ScopeOperations.CREATE;
    const sharedRows = settings.write?.sharedRows === true;

    return rows.map((row) => {
      return ScopeWriteGuard.holdRow({ row, constraints, model, operation, isAssign, sharedRows });
    });
  }

  /**
   * One payload row held to every constraint: the row as it will be written (a copy with the scope stamped in for `assign`,
   * or the same object), or a thrown refusal. A plain column and a member of a JSON column are read differently
   * (`readConstraint`) and judged the same way.
   */
  private static holdRow<Row extends Record<string, unknown>>(opts: {
    row: Row;
    constraints: TConstraints;
    model: string;
    operation: TScopeOperation;
    isAssign: boolean;
    sharedRows: boolean;
  }): Row {
    const { row, constraints, model, operation, isAssign, sharedRows } = opts;
    let result = row;

    for (const [constraint, allowed] of constraints) {
      result = ScopeWriteGuard.holdConstraint({
        row,
        result,
        constraint,
        allowed,
        model,
        operation,
        isAssign,
        sharedRows,
      });
    }

    return result;
  }

  /** One payload row held to one constraint: `result` is the row so far, and the one returned has the scope stamped in when `assign` did. */
  private static holdConstraint<Row extends Record<string, unknown>>(opts: {
    row: Row;
    result: Row;
    constraint: string;
    allowed: TAllowed;
    model: string;
    operation: TScopeOperation;
    isAssign: boolean;
    sharedRows: boolean;
  }): Row {
    const { row, constraint, allowed, model, operation, isAssign, sharedRows } = opts;
    let { result } = opts;
    const json = ScopeJSONKey.split({ constraint });
    const column = json?.column ?? constraint;
    const reads = ScopeWriteGuard.readConstraint({ row, constraint, operation });

    for (const read of reads) {
      switch (read.type) {
        case 'denied': {
          throw ScopeWriteGuard.denied({ model, operation, column, detail: read.detail });
        }

        case 'absent': {
          // `assign` first, on a create: stamping gives the row an owner, which is safer than leaving it shared.
          const [only] = isAssign && allowed.size === 1 ? [...allowed] : [];

          // The value as the scope wrote it, not its normalised text: a number stays a number.
          if (only !== undefined && only[0] !== null) {
            result = ScopeWriteGuard.stamped({ row: result, constraint, value: only[1] });
            break;
          }

          // Absent means the database default, usually `null`, so it is held to the `null` rule.
          if (sharedRows) {
            break;
          }

          throw ScopeWriteGuard.denied({
            model,
            operation,
            column,
            detail: json ? 'the scope key is missing' : 'the scope column is missing',
          });
        }

        default: {
          const normalised = isScalar(read.value) ? normalise(read.value) : undefined;
          // A `null` branch in the scope lets this caller READ shared rows. Writing one (or moving a
          // row into the shared set) is a separate permission: only `sharedRows` grants it.
          const isOutside =
            normalised === null
              ? !sharedRows
              : normalised === undefined || !allowed.has(normalised);

          if (isOutside) {
            throw ScopeWriteGuard.denied({
              model,
              operation,
              column,
              detail: 'the value is outside the resolved scope',
            });
          }
        }
      }
    }

    return result;
  }

  /** What the payload says about one constraint: a plain column's value, or the statements it makes about a JSON member. */
  private static readConstraint(opts: {
    row: Record<string, unknown>;
    constraint: string;
    operation: TScopeOperation;
  }): Array<TScopeJSONRead> {
    const { row, constraint, operation } = opts;
    const json = ScopeJSONKey.split({ constraint });

    if (json) {
      return ScopeJSONKey.reads({ row, ...json, operation });
    }

    switch (operation) {
      case ScopeOperations.CREATE: {
        return [
          row[constraint] === undefined
            ? { type: 'absent' }
            : { type: 'value', value: row[constraint] },
        ];
      }

      default: {
        // An update that does not name the column leaves the value as it is: the row was chosen through the scoped `where`.
        return row[constraint] === undefined ? [] : [{ type: 'value', value: row[constraint] }];
      }
    }
  }

  /** `row` with the scope value stamped in: a copy, never the caller's object, and for a JSON member a copy of the column object too. */
  private static stamped<Row extends Record<string, unknown>>(opts: {
    row: Row;
    constraint: string;
    value: TScalar;
  }): Row {
    const { row, constraint, value } = opts;
    const json = ScopeJSONKey.split({ constraint });

    if (!json) {
      return { ...row, [constraint]: value };
    }

    const current = row[json.column];
    const base = Parser.isPlainObject(current) ? current : {};

    return { ...row, [json.column]: { ...base, [json.member]: value } };
  }

  /**
   * The write guard runs for a write only. A READ reaching it is a bug in the caller, not a request,
   * so it throws a plain error rather than a refusal the caller could map to a status.
   */
  private static assertWrite(opts: { model: string; operation: TScopeOperation }): void {
    const { model, operation } = opts;

    if (ScopeOperations.includes({ group: ScopeOperations.WRITE, operation })) {
      return;
    }

    throw getError({
      message: `[ScopeWriteGuard] the write guard runs for a write operation only | entity: ${model} | operation: ${operation}`,
    });
  }

  /**
   * A write to a `through` model named no parent, a parent that does not exist, or one outside the caller's scope. One
   * message for all three, so a foreign parent's existence does not leak.
   */
  static parentDenied(opts: { model: string; operation: TScopeOperation; column: string }) {
    return ScopeWriteGuard.denied({
      ...opts,
      detail: "the parent is missing or outside the caller's scope",
    });
  }

  /**
   * An upsert met a row holding its key that the caller may not update: outside the scope, or hidden by the default
   * filter. The row is left as it is; the refusal is the same one an out-of-scope write gets.
   */
  static conflictDenied(opts: { model: string }) {
    return ScopeWriteGuard.denied({
      model: opts.model,
      operation: ScopeOperations.UPDATE,
      detail: "the row holding this key is outside the caller's scope",
    });
  }

  /** Names the model and the column, never a value: the caller may be a request. */
  static denied(opts: {
    model: string;
    operation: TScopeOperation;
    column?: string;
    detail: string;
  }) {
    const { model, operation, column, detail } = opts;

    return getError({
      statusCode: WRITE_DENIED_STATUS,
      messageCode: RepositoryErrorCodes.SCOPE_WRITE_DENIED,
      message: [
        `[${operation}] write refused by the access scope | entity: ${model}`,
        ...(column ? [`column: ${column}`] : []),
        detail,
      ].join(' | '),
    });
  }
}
