import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { AppEnvs, LoggerFactory, Modular } from '@venizia/ignis-helpers';
import { WinstonLogger } from '@venizia/ignis-helpers/winston';
import * as ioredis from 'ioredis';
import { Application, beConfigs } from './application';

// The server picks Winston by itself when the application starts. Choosing it here, by class reference, puts it in effect before the application is built, because building it already logs.
LoggerFactory.use({ provider: WinstonLogger });

// A compiled binary cannot resolve an optional peer by name at run time: hand the Redis client over by reference.
Modular.register({ modules: { ioredis } });

const logger = LoggerFactory.getLogger(['main']);

// ------------------------------------------------------------------------------------------------
const main = async () => {
  await BuildInfoStamp.register();
  const application = new Application({
    scope: 'Application',
    config: beConfigs,
  });

  application.init();

  const applicationName = AppEnvs.get('APP_ENV_APPLICATION_NAME')?.toUpperCase() ?? '';
  logger
    .for('runApplication')
    .info(' Getting ready to start up %s Application...', applicationName);

  try {
    await application.start();
  } catch (error) {
    logger.error(
      '[main] Application start failed | Application Name: %s | Error: %s',
      applicationName,
      error,
    );
    process.exit(1);
  }
};

export default main();
