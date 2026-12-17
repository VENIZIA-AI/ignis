const isNamedRow = (value: unknown): value is { name: string } => {
  return (
    typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string'
  );
};

/** The rows an include loaded under `relation` that `isRelated` accepts: the key is not part of the table's row type. */
export const relatedRowsOf = <Related>(opts: {
  row: object;
  relation: string;
  isRelated: (value: unknown) => value is Related;
}): Array<Related> => {
  const related: unknown = Reflect.get(opts.row, opts.relation);

  if (related === undefined) {
    return [];
  }

  if (!Array.isArray(related)) {
    throw new Error(`The include under '${opts.relation}' is not an array`);
  }

  // An element that fails the guard throws instead of being dropped: a dropped row would turn an
  // assertion that nothing leaked (an empty list, a `not.toContain`) into a check of nothing.
  return related.map((element: unknown) => {
    if (!opts.isRelated(element)) {
      throw new Error(`An element of the include under '${opts.relation}' has an unexpected shape`);
    }

    return element;
  });
};

/** The named rows an include loaded under `relation`. */
export const relatedOf = (opts: { row: object; relation: string }): Array<{ name: string }> => {
  return relatedRowsOf({ ...opts, isRelated: isNamedRow });
};
