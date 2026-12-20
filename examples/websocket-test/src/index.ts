import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { LoggerFactory, Modular } from '@venizia/ignis-helpers';
import { WinstonLogger } from '@venizia/ignis-helpers/winston';
import ioredis from 'ioredis';
import { Application } from './application';

// A compiled binary cannot load the default provider at run time; only a class reference carries it into the bundle.
// It is registered before the application is built, because building it already logs.
LoggerFactory.use({ provider: WinstonLogger });

// A compiled binary cannot resolve an optional peer by name at run time: hand the Redis client over by reference.
Modular.register({ modules: { ioredis } });

const application = new Application({
  scope: 'Application',
  config: {
    host: '0.0.0.0',
    port: Number(process.env.PORT ?? 3000),
    path: { base: '/api', isStrict: false },
    artifacts: AutoArtifacts,
  },
});

const main = async () => {
  await BuildInfoStamp.register();
  application.init();
  await application.start();
};

main().catch((error: unknown) => {
  LoggerFactory.getLogger(['main']).error('Application start failed | Error: %o', error);
  process.exit(1);
});
