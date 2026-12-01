import { QueryOperators } from '@venizia/ignis-filter';

/** Whether a resolved row scope can restrict anything: one rule for the relational repositories and the search controller. */
export class ScopeWhereUtility {
  /** A non-empty plain object whose every value is defined, and whose `and` / `or` branches are themselves usable (an `and` has at least one). */
  static isUsable(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return false;
    }

    const entries = Object.entries(value);

    if (entries.length === 0) {
      return false;
    }

    return entries.every(([key, entry]) => {
      if (entry === undefined) {
        return false;
      }

      // An operator object is read one level in: `{ in: undefined }` is a resolver that built nothing, not a condition.
      if (
        key !== QueryOperators.AND &&
        key !== QueryOperators.OR &&
        typeof entry === 'object' &&
        entry !== null &&
        !Array.isArray(entry) &&
        !(entry instanceof Date) &&
        Object.getPrototypeOf(entry) === Object.prototype &&
        Object.values(entry).some((operand) => operand === undefined)
      ) {
        return false;
      }

      // An empty `and` is "all of nothing", true for every row, so it restricts nothing. An empty `or` matches nothing and stays.
      if (key === QueryOperators.AND) {
        return (
          Array.isArray(entry) &&
          entry.length > 0 &&
          entry.every((branch) => ScopeWhereUtility.isUsable(branch))
        );
      }

      if (key === QueryOperators.OR) {
        return Array.isArray(entry) && entry.every((branch) => ScopeWhereUtility.isUsable(branch));
      }

      return true;
    });
  }
}
