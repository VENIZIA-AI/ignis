import { BaseLogger } from '../base.ts';
import { type ILogger, type TLogLevel } from '../common/index.ts';
import { LogFormat } from '../formatting/index.ts';
import { PinoBackingLogger } from './backing.ts';

/** pino provider satisfying `ILoggerProvider`, staying pino-native: numeric levels, `msg`, epoch `time`, pid/hostname pass through unchanged. No custom-instance param on `get()` unlike `WinstonLogger.get` - advanced/test injection goes through `PinoBackingLogger.set()`. */
export class PinoLogger extends BaseLogger {
  private static cache = new Map<string, PinoLogger>();

  private constructor(scope: string) {
    super({ scope });
  }

  static get(scope: string): PinoLogger {
    let cached = this.cache.get(scope);

    if (!cached) {
      cached = new PinoLogger(scope);
      this.cache.set(scope, cached);
    }

    return cached;
  }

  /** Resolves the backing instance at WRITE time and never caches it, so `PinoBackingLogger.set()` takes effect for every already-issued scope immediately. */
  protected write(opts: { level: TLogLevel; message: string; args: unknown[] }) {
    const line =
      opts.args.length > 0
        ? LogFormat.message({ message: opts.message, args: opts.args })
        : opts.message;

    const backing = PinoBackingLogger.get();
    backing[opts.level](this._formattedPrefix + line);
  }

  protected child(opts: { scope: string }): ILogger {
    return PinoLogger.get(opts.scope);
  }
}
