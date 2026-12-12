import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..', '..', '..');
const PATH = join(ROOT, '.github/workflows/ci.yml');

interface IJob {
  needs?: string | string[];
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: { include?: { targets: string; flags?: string }[] };
  };
}

interface IWorkflow {
  name?: string;
  'run-name'?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean | string };
  jobs?: Record<string, IJob>;
}

// The Checks workflow gates a pull request. A release commit goes to develop without one, so a `push`
// trigger would make a release chain pay for a full run per package; a superseded pull request run is
// replaced, a manual run is not. Read as text, held to those few rules.
describe('ci.yml', () => {
  const workflow = existsSync(PATH) ? readFileSync(PATH, 'utf8') : '';
  const parsed = (workflow === '' ? {} : Bun.YAML.parse(workflow)) as IWorkflow;

  test('the workflow exists and has its gate jobs, each one but the source gates waiting for the build', () => {
    const jobs = parsed.jobs ?? {};

    expect(workflow.length).toBeGreaterThan(0);
    expect(Object.keys(jobs).sort()).toEqual(['build', 'docs', 'gates', 'lint', 'package', 'test']);
    for (const name of ['docs', 'lint', 'package', 'test']) {
      expect(jobs[name]?.needs).toBe('build');
    }
  });

  test('every package has its suite in one test leg, and a sharded suite runs all its shards', () => {
    const legs = parsed.jobs?.['test']?.strategy?.matrix?.include ?? [];
    const packages = readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const runs = new Map<string, string[]>();
    for (const leg of legs) {
      for (const target of leg.targets.split(' ')) {
        runs.set(target, [...(runs.get(target) ?? []), leg.flags ?? '']);
      }
    }

    expect([...runs.keys()].sort()).toEqual(packages.map((name) => `test-${name}`).sort());
    for (const flags of runs.values()) {
      const shards = flags.map((value) => /--shard=(\d+)\/(\d+)/.exec(value));
      if (shards.every((shard) => shard === null)) {
        expect(flags.length).toBe(1);
        continue;
      }

      expect(shards.map((shard) => shard?.[1]).sort()).toEqual(
        shards.map((_, index) => String(index + 1)),
      );
      expect(shards.every((shard) => shard?.[2] === String(flags.length))).toBe(true);
    }
  });

  test('no gate is dropped', () => {
    const gates = [
      'make controls-check',
      'make catalog-check',
      'make okf-check-strict',
      'make changelog-check',
      'make vulcan-sync vulcan-doctor',
      'make purity-test',
      'make test-scripts',
      'make docs wiki-links-check wiki-anchors-check api-check api-undocumented',
      'make build-checks',
      'make examples-check',
      'bun run test',
      'sh scripts/grpcurl.sh',
      'make preset-smoke',
      'make lint-all',
      'purity-inversion purity-filter purity-helpers purity-kernel purity-core-worker purity-connectors',
      'make clean-install',
      'tmp-leak/cli.ts snapshot',
      'tmp-leak/cli.ts verify',
    ];

    expect(gates.filter((gate) => !workflow.includes(gate))).toEqual([]);
  });

  test('it runs on a pull request to develop or main and on a manual run, and on nothing else', () => {
    expect(Object.keys(parsed.on ?? {}).sort()).toEqual(['pull_request', 'workflow_dispatch']);
    expect(parsed.on?.['pull_request']).toEqual({ branches: ['develop', 'main'] });
  });

  test('it has no push trigger, so a release commit does not start a run', () => {
    expect(parsed.on).not.toHaveProperty('push');
    expect(workflow).not.toMatch(/^\s{2}push:/m);
  });

  test('a newer push to a pull request cancels the older run, a manual run that is running is not cancelled', () => {
    expect(parsed.concurrency?.group).toBe('ci-${{ github.ref }}');
    expect(parsed.concurrency?.['cancel-in-progress']).toBe(
      "${{ github.event_name == 'pull_request' }}",
    );
  });

  test('it only reads the repository, and a pull request run is titled by the pull request', () => {
    expect(parsed.permissions).toEqual({ contents: 'read' });
    expect(parsed['run-name']).toBe('${{ github.event.pull_request.title || github.ref_name }}');
  });
});
