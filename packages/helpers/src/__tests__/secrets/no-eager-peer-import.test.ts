import { describe, expect, test } from 'bun:test';
import { PACKAGE_ROOT } from '../package/package-root';
import { SpawnUtility } from '@venizia/dev-configs/testing';

/** node-vault and @dotenvx/dotenvx are OPTIONAL peers - importing the secrets barrel must load neither; their helpers live behind sub-paths and the factory reaches them only via dynamic import, so a stray `export * from './hashicorp'` would reintroduce the eager import. */
const loadsPeer = async (specifier: string, peerPathFragment: string): Promise<boolean> => {
  const probe = `
    await import(${JSON.stringify(specifier)});
    const loaded = Object.keys(require.cache ?? {}).some(p => p.includes(${JSON.stringify(peerPathFragment)}));
    console.log(loaded ? 'PEER_LOADED' : 'PEER_ABSENT');
  `;
  const result = SpawnUtility.spawnSyncBounded({
    cmd: ['bun', '-e', probe],
    cwd: PACKAGE_ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const stdout = result.stdout.toString();

  if (!stdout.includes('PEER_LOADED') && !stdout.includes('PEER_ABSENT')) {
    throw new Error(
      `[no-eager-peer-import] probe failed | stdout: ${stdout} | stderr: ${result.stderr.toString()}`,
    );
  }

  return stdout.includes('PEER_LOADED');
};

describe('secrets barrel keeps peers optional', () => {
  test('secrets barrel loads zero node-vault modules', async () => {
    const result = await loadsPeer('./src/modules/secrets/index.ts', '/node_modules/node-vault/');
    expect(result).toBe(false);
  });
  test('secrets barrel loads zero dotenvx modules', async () => {
    const result = await loadsPeer('./src/modules/secrets/index.ts', '/node_modules/@dotenvx/');
    expect(result).toBe(false);
  });
});
