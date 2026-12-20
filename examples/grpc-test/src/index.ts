import { Application } from '#src/application';
import { ApplicationConfig } from '#src/common/application-configs';
import { EnvKeys } from '#src/common/env-keys';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { AppEnvs, LoggerFactory, Parser } from '@venizia/ignis-helpers';
import { DurationUnits } from '@venizia/ignis-helpers/common';

// `AppEnvs` holds the `APP_ENV_` variables only.
const port = AppEnvs.get(EnvKeys.APP_ENV_SERVER_PORT, {
  transform: (raw) => {
    return Parser.toNumber({ input: raw });
  },
  defaultValue: 3000,
});

const application = new Application({
  scope: 'Application',
  // Loopback by default. Set APP_ENV_SERVER_HOST to serve other machines, behind a TLS proxy.
  config: {
    ...ApplicationConfig.build({ port }),
    host: AppEnvs.get(EnvKeys.APP_ENV_SERVER_HOST, { defaultValue: '127.0.0.1' }),
    artifacts: AutoArtifacts,
  },
});

const main = async () => {
  await BuildInfoStamp.register();
  application.init();
  await application.start();

  // SIGTERM and SIGINT: wait for the calls in flight, abort the rest, close both servers and the database.
  application.installShutdownSignals({ timeout: { value: 15, unit: DurationUnits.SECOND } });
};

main().catch((error: unknown) => {
  LoggerFactory.getLogger(['main']).error('Application start failed | Error: %o', error);
  process.exit(1);
});
