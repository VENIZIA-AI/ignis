/** How long `task` takes, in milliseconds. */
export const timed = async (task: () => Promise<unknown>) => {
  const startedAt = performance.now();
  await task();

  return performance.now() - startedAt;
};
