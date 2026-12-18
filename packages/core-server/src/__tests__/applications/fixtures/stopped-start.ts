// A process of its own: whether it ends, and with what, cannot be seen from inside the test runner.
// bun stopped-start.ts <boot|post-start> <uncaught|catch|catch-exit>
import { BaseApplication } from '#src/applications/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution } from '@venizia/ignis-helpers/core';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { DurationUnits } from '@venizia/ignis-helpers/common';

const [moment, caller] = process.argv.slice(2);

const report = (line: string) => {
  return process.stdout.write(`\nREPORT ${line}\n`);
};

class FixtureApplication extends BaseApplication {
  constructor() {
    super({
      scope: 'FixtureApplication',
      config: { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: false } },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'stopped-start', version: '0.0.0', description: 'stopped start' };
  }

  override staticConfigure() {}

  override async preConfigure() {
    this.registerPostStartHook({
      identifier: 'signal',
      hook: () => {
        return this.signalAt({ moment: 'post-start' });
      },
    });
    this.registerPostStartHook({
      identifier: 'late',
      hook: () => {
        return this.open();
      },
    });

    if (moment === 'boot') {
      await this.signalAt({ moment: 'boot' });
      this.open();
    }
  }

  override postConfigure() {}

  override setupMiddlewares() {}

  /** Asks the process to end, and goes on once the stop it starts is over. */
  private async signalAt(opts: { moment: string }) {
    if (opts.moment !== moment) {
      return;
    }

    const closed = Promise.withResolvers<void>();
    this.registerPostStopHook({
      identifier: 'probe',
      hook: () => {
        return closed.resolve();
      },
    });
    process.kill(process.pid, 'SIGTERM');
    await closed.promise;
    // What a boot opens after that stop: only the interrupted start() can close it.
    await Execution.sleep({ duration: { value: 50, unit: DurationUnits.MILLISECOND } });
  }

  /** A handle that keeps the process alive until its closer runs. */
  private open() {
    const timer = setInterval(() => {}, 1_000);
    report('opened');
    this.registerPostStopHook({
      identifier: 'consumer',
      hook: () => {
        clearInterval(timer);
        report('closed');
      },
    });
  }
}

const application = new FixtureApplication();

application.init();

application.installShutdownSignals();

process.on('exit', (code) => {
  return report(`exit ${code}`);
});

if (caller === 'uncaught') {
  await application.start();
}

try {
  await application.start();
} catch (error) {
  report(String(error));

  if (caller === 'catch-exit') {
    process.exit(1);
  }
}
