import { ResolvedScope } from '#src/common/internal/index';
import { QueryOperators, ScopeFilters } from '@venizia/ignis-kernel';
import type { IModelAccessSettings, TScopeOperation, TWhere } from '@venizia/ignis-kernel';
import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';
import type { TNullable } from '@venizia/ignis-helpers/common';

/**
 * The `where` that matches zero rows - shared by the repository tier's `applyScopeFilter` and the
 * dialect tier's `toInclude`, so an unresolved or denied row scope compiles to the same deny
 * predicate everywhere rather than two copies of a security predicate that could drift apart.
 */
export class ScopeFilterDenial {
  /** The empty `inq` compiles to `sql\`false\`` in every dialect, deterministically matching zero rows. */
  static where<DataObject>(): TWhere<DataObject> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- every row of these repositories has an `id`, which the unresolved `DataObject` cannot show
    return { id: { [QueryOperators.INQ]: [] } } as TWhere<DataObject>;
  }
}

/**
 * What a model's `access.resolve` returned, read once, the same way by the read path and the write guard.
 *
 * A scope is the symbol `ScopeFilters.UNRESTRICTED`, a usable `where`, or nothing (`null` / `undefined`). Anything else
 * is a resolver that built something wrong, such as `false`, `0`, `''`, a list, `{}`, or an object with a key that is
 * `undefined` (`{ merchantId: user.merchantId }` for a user without one). Reading it as "no restriction" would open
 * every row, so it is nothing: the scope was not resolved, and `onMissing` decides (deny by default).
 */
export class ScopeResolution {
  /** Whether the current frame is a system run, which no row scope holds. */
  static isSystem(): boolean {
    return Execution.current()?.mode === ExecutionModes.SYSTEM;
  }

  /**
   * The scope of one call, the single place it is asked for: every row in a system frame, without calling `resolve`;
   * else what `resolve` answers for the operation and the current frame.
   */
  static resolve<DataObject>(opts: {
    settings: IModelAccessSettings;
    operation: TScopeOperation;
  }): TNullable<TWhere<DataObject>> | typeof ScopeFilters.UNRESTRICTED {
    const { settings, operation } = opts;

    if (ScopeResolution.isSystem()) {
      return ScopeFilters.UNRESTRICTED;
    }

    const scope = Execution.current();

    return ScopeResolution.normalize({ value: settings.resolve({ operation, scope }) });
  }

  static normalize<DataObject>(opts: {
    value: unknown;
  }): TNullable<TWhere<DataObject>> | typeof ScopeFilters.UNRESTRICTED {
    const { value } = opts;

    if (value === ScopeFilters.UNRESTRICTED) {
      return ScopeFilters.UNRESTRICTED;
    }

    if (value === null || value === undefined) {
      return value;
    }

    return ResolvedScope.isUsable(value) ? value : null;
  }
}
