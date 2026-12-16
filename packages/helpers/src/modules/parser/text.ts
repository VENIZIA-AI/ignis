/** Splits a delimited string into trimmed, non-empty entries - the transform for list-shaped env values (e.g. `AppEnvs.get(KEY, { transform: (input) => Parser.toDelimitedArray({ input }) })`). */
export const toDelimitedArray = (opts: { input: unknown; separator?: string }): string[] => {
  const { input, separator = ',' } = opts;

  if (input === undefined || input === null) {
    return [];
  }

  return String(input)
    .split(separator)
    .map((entry) => {
      return entry.trim();
    })
    .filter((entry) => {
      return entry.length > 0;
    });
};

/**
 * A trimmed value, or `undefined` when the input is absent or carries nothing but whitespace.
 *
 * Written for environment reads. `KEY=` in a deployment file is a pipeline that forgot to export the
 * value, but `process.env.KEY` answers `''` for it, and `''` walks straight past `??`:
 *
 * ```ts
 * process.env.APP_ENV_LOGGER_FORMAT ?? 'text'                                     // '' when the line is blank
 * Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FORMAT }) ?? 'text' // 'text'
 * ```
 *
 * Reach for this rather than `||`, which reads `'0'` as blank as well.
 */
export const blankToUndefined = (opts: { input: string | undefined }): string | undefined => {
  const trimmed = opts.input?.trim();

  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
};
