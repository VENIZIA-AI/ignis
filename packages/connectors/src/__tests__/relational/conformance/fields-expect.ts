import { expect } from 'bun:test';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';

/** Awaits a read and compares what it answered, type for type. */
export const expectRead = async (read: Promise<unknown>, expected: unknown) => {
  const answered = await read;

  expect(answered).toStrictEqual(expected);
};

/** Runs a read that must be refused with a message holding `text`. */
export const expectRefusal = async (task: () => Promise<unknown>, text: string) => {
  const error = await captureRejection(task);

  expect(String(error)).toContain(text);
};

/** What a read rejected with, and how many statements the database client received meanwhile. */
export const refusalOf = async (opts: {
  task: () => Promise<unknown>;
  statementsOf: (task: () => Promise<unknown>) => Promise<number>;
}) => {
  let captured: Promise<unknown> | undefined;
  const sent = await opts.statementsOf(() => {
    captured = captureRejection(opts.task);

    return captured;
  });
  const error = await captured;

  return { sent, error };
};
