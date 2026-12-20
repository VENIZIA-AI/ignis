import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The replacement a `FrameworkAPIPatterns` message names must exist, compile and answer what the message says. The
 * proofs, with the typed imports that `bun check` reads, are in `framework-api-forms.proofs.ts`; this file runs
 * them against the built packages. A message that names a call the proofs do not prove fails the first test, so a
 * message cannot change without its proof. Skipped, and said so in the output, in a job that builds neither the
 * helpers nor dev-configs. Not proven: `BrowserStorage`, `useStoredState` and `RuntimeConfig` (ARDOR) and
 * `NativeFetcher` (needs a network).
 */

const REPO_ROOT = resolve(import.meta.dir, '..', '..', '..');
const BUILT = [
  'packages/helpers/dist/esm/core.js',
  'packages/dev-configs/dist/linters/house/framework-api-patterns.js',
].every((entry) => {
  return existsSync(join(REPO_ROOT, entry));
});

if (!BUILT) {
  console.log(
    'framework-api-forms: skipped, the helpers and dev-configs are not both built in this job',
  );
}

const proofs = BUILT ? await import('./framework-api-forms.proofs') : undefined;
const PROOFS = proofs?.PROOFS ?? {};
const FrameworkAPIPatterns = proofs?.FrameworkAPIPatterns;

/** Named in a message and not run here: ARDOR is not a dependency of this repository's packages. */
const NOT_PROVEN = ['RuntimeConfig.getRequired({ key })'];

/** Every code span of a message that reads as a call on a class: `Name.member(...)`. */
const CALL_SPAN = /`([A-Z][A-Za-z]*\.[^`]*\([^`]*)`/g;

describe.skipIf(!BUILT)('the replacements the framework-api messages name', () => {
  test('every call a message names has a proof, and every proof is in its message', () => {
    for (const row of FrameworkAPIPatterns?.TABLE ?? []) {
      const named = [...row.message.matchAll(CALL_SPAN)].map((match) => {
        return match[1];
      });
      const proven = (PROOFS[row.id] ?? []).map((proof) => {
        return proof.span;
      });

      for (const span of proven) {
        expect({ row: row.id, span, inMessage: row.message.includes(`\`${span}\``) }).toEqual({
          row: row.id,
          span,
          inMessage: true,
        });
      }

      // `AppEnvs.get(key)` in a message is a call; a form inside a longer span is proven by that span.
      expect({
        row: row.id,
        unproven: named.filter(
          (span) => !proven.includes(span ?? '') && !NOT_PROVEN.includes(span ?? ''),
        ),
      }).toEqual({
        row: row.id,
        unproven: [],
      });
    }
  });

  for (const [id, proofs] of Object.entries(PROOFS)) {
    for (const proof of proofs) {
      test(`${id}: ${proof.span}`, async () => {
        expect(await proof.run()).toEqual(proof.expected);
      });
    }
  }
});
