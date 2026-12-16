/** Fills or empties the runner of this process, which an application can only fill once. */
export const useExecutionRunner = (opts: { isInstalled: boolean }) => {
  globalThis.ignisExecutionRunner = opts.isInstalled
    ? {
        read: () => {
          return undefined;
        },
        capture: () => {
          return { values: {} };
        },
        run: (options) => {
          return options.task();
        },
        runFrame: (options) => {
          return options.task();
        },
      }
    : undefined;
};
