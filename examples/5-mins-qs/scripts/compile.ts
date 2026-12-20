import { BunCompiler } from '@venizia/dev-configs/compilers';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';

const buildInfoDefine = await BuildInfoStamp.define();

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create()],
  define: buildInfoDefine,
});
