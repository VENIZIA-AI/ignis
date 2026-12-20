import { SqliteQueryExecutor } from '#src/relational/sqlite/query/executor';
import { describe, expect, test } from 'bun:test';

const SYNTAX = new Error('SQLITE_ERROR: near "order": syntax error');

/** A connector that answers every statement the way `answer` says, and counts them. */
const connectorWith = (answer: () => unknown) => {
  const sent: unknown[] = [];

  return {
    sent,
    connector: {
      all: async (statement: unknown) => {
        sent.push(statement);

        return answer();
      },
    },
  };
};

describe('SqliteQueryExecutor.hasOrderedAggregate', () => {
  const executor = new SqliteQueryExecutor();

  /** What the executor says for a connector: yes, no, or the error that reached the caller. */
  const askedOf = async (opts: { connector: ReturnType<typeof connectorWith>['connector'] }) => {
    try {
      // @ts-expect-error: the executor needs a connector only for its `all`, which this one has
      const has = await executor.hasOrderedAggregate({ connector: opts.connector });

      return has ? 'yes' : 'no';
    } catch (error) {
      return String(error);
    }
  };

  test('a syntax error means no, and the answer is remembered', async () => {
    const { connector, sent } = connectorWith(() => {
      throw SYNTAX;
    });
    const first = await askedOf({ connector });
    const second = await askedOf({ connector });

    expect([first, second]).toEqual(['no', 'no']);
    expect(sent).toHaveLength(1);
  });

  test('a syntax error under a wrapper means no too', async () => {
    const { connector } = connectorWith(() => {
      throw new Error('Failed query', { cause: SYNTAX });
    });

    const answer = await askedOf({ connector });

    expect(answer).toBe('no');
  });

  test('an answer means yes, and the answer is remembered', async () => {
    const { connector, sent } = connectorWith(() => {
      return [{ ordered: '[1]' }];
    });
    const first = await askedOf({ connector });
    const second = await askedOf({ connector });

    expect([first, second]).toEqual(['yes', 'yes']);
    expect(sent).toHaveLength(1);
  });

  test('any other error reaches the caller and is asked again', async () => {
    let failing = true;
    const { connector, sent } = connectorWith(() => {
      if (failing) {
        throw new Error('the server went away');
      }

      return [{ ordered: '[1]' }];
    });
    const failed = await askedOf({ connector });

    failing = false;

    const answered = await askedOf({ connector });

    expect(failed).toContain('the server went away');
    expect(answered).toBe('yes');
    expect(sent).toHaveLength(2);
  });

  test('each connector is asked once on its own', async () => {
    const first = connectorWith(() => {
      return [{ ordered: '[1]' }];
    });
    const second = connectorWith(() => {
      throw SYNTAX;
    });
    const yes = await askedOf({ connector: first.connector });
    const no = await askedOf({ connector: second.connector });

    expect([yes, no]).toEqual(['yes', 'no']);
    expect(first.sent).toHaveLength(1);
    expect(second.sent).toHaveLength(1);
  });
});
