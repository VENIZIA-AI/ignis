import { afterEach, describe, expect, test } from 'bun:test';
import { ErrorPrettier, LogFormat } from '#src/modules/logger/index';
import { REDACTED, Redact } from '#src/common/index';

const PASSWORD = 'hunter2';

const TOKEN = 'abcdefghijklmnop';

const probeError = (): Error => {
  return new Error(`connect failed postgres://ada:${PASSWORD}@db:5432/app`, {
    cause: new Error(`Bearer ${TOKEN}`),
  });
};

const expectMasked = (text: string): void => {
  expect(text).not.toContain(PASSWORD);
  expect(text).not.toContain(TOKEN);
  expect(text).toContain(REDACTED);
};

describe('an Error logged with %s is masked', () => {
  test('its message and its cause, in the text format', () => {
    const text = LogFormat.message({ message: 'x: %s', args: [probeError()] });

    expectMasked(text);
    expect(text).toContain('connect failed postgres://ada:');
  });

  test('its message and its cause, in the json format', () => {
    const json = ErrorPrettier.format({ error: probeError(), format: 'json' });

    expectMasked(json);
  });

  test('a cause two levels down', () => {
    const error = new Error('outer', {
      cause: new Error('middle', { cause: new Error(`inner postgres://ada:${PASSWORD}@db/app`) }),
    });

    expect(ErrorPrettier.format({ error, format: 'text' })).not.toContain(PASSWORD);
    expect(ErrorPrettier.format({ error, format: 'json' })).not.toContain(PASSWORD);
  });

  test('an AggregateError member inside a cause', () => {
    const member = new Error(`member postgres://ada:${PASSWORD}@db/app`);
    const error = new Error('outer', { cause: new AggregateError([member], 'many') });

    expect(ErrorPrettier.format({ error, format: 'text' })).not.toContain(PASSWORD);
    expect(ErrorPrettier.format({ error, format: 'json' })).not.toContain(PASSWORD);
  });

  test('the diagnostics a driver adds', () => {
    const error = Object.assign(new Error('failed'), {
      detail: `Key token=${TOKEN} already exists`,
      hint: `retry with Bearer ${TOKEN}`,
    });

    expect(ErrorPrettier.format({ error, format: 'text' })).not.toContain(TOKEN);
    expect(ErrorPrettier.format({ error, format: 'json' })).not.toContain(TOKEN);
  });

  test('a stack frame', () => {
    const error = new Error('failed');
    error.stack = `Error: failed\n    at connect (postgres://ada:${PASSWORD}@db/app:1:1)`;

    expect(ErrorPrettier.format({ error, format: 'text' })).not.toContain(PASSWORD);
    expect(ErrorPrettier.format({ error, format: 'json' })).not.toContain(PASSWORD);
  });

  test('a message with nothing secret is unchanged', () => {
    const text = ErrorPrettier.format({ error: new Error('plain failure'), format: 'text' });

    expect(text).toContain('message: plain failure');
  });
});

describe('summarize stays the raw projection', () => {
  test('it still returns the raw message, and format does not change it', () => {
    const error = probeError();
    const summary = ErrorPrettier.summarize({ error });

    ErrorPrettier.format({ error, format: 'text' });

    expect(summary.message).toContain(PASSWORD);
    expect(summary.cause?.message).toContain(TOKEN);
  });
});

describe('the redaction switch', () => {
  const original = process.env.APP_ENV_LOGGER_DO_REDACT;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.APP_ENV_LOGGER_DO_REDACT;
    } else {
      process.env.APP_ENV_LOGGER_DO_REDACT = original;
    }
  });

  test('turned off, the message prints as written', () => {
    process.env.APP_ENV_LOGGER_DO_REDACT = 'false';

    expect(ErrorPrettier.format({ error: probeError(), format: 'text' })).toContain(PASSWORD);
  });
});

describe('Redact.urlCredentials', () => {
  test('a valid url with a bad percent escape does not throw', () => {
    const masked = Redact.urlCredentials({ url: 'postgres://ada:hunter2@db/app?x=%zz' });

    expect(masked).toBe(`postgres://ada:${REDACTED}@db/app?x=%zz`);
  });

  test('an escape in the path stays as the URL class writes it', () => {
    const masked = Redact.urlCredentials({ url: 'postgres://ada:hunter2@db/a%20b?x=1' });

    expect(masked).toBe(`postgres://ada:${REDACTED}@db/a%20b?x=1`);
  });

  test('a url with no password, and a string that is no url, come back unchanged', () => {
    expect(Redact.urlCredentials({ url: 'postgres://ada@db/app' })).toBe('postgres://ada@db/app');
    expect(Redact.urlCredentials({ url: 'not a url' })).toBe('not a url');
  });
});
