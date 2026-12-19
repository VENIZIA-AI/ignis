import { Modular } from '#src/modules/modular/index';

try {
  await Modular.load({ module: '@definitely/not-installed' });
} catch (error) {
  console.log(error instanceof Error ? error.message : String(error));
}
