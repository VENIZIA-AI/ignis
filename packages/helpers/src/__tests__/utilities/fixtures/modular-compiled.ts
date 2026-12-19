import { Modular } from '#src/modules/modular/index';

const report = (label: string, run: () => unknown) => {
  return Promise.resolve()
    .then(run)
    .catch((error) => {
      console.log(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    });
};

await report('load', () => {
  return Modular.load({ module: '@definitely/not-installed' });
});

await report('worker', () => {
  return Modular.assertInstalled({ modules: ['@definitely/not-installed'] });
});
