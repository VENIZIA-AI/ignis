/**
 * The changelog sidebar in `config.mts` is hand-maintained, so it drifts: nine entries went missing
 * between 2026-07-20 and 2026-08-02 with a green build every time, because an unlinked page is not a
 * dead link. This fails the build instead.
 *
 * The changelog entries are not in a menu: `content/changelogs/index.md` mounts the index component,
 * which lists every dated entry from the files themselves, so an entry cannot be missed.
 */

import { Glob } from 'bun';
import { writeSync } from 'node:fs';

const WIKI = new URL('..', import.meta.url).pathname;

const CONTENT = `${WIKI}content`;

const CONFIG = `${WIKI}site/.vitepress/config.mts`;

/** Author-facing skeletons, deliberately never linked from a reader-facing menu. */
const UNLISTED = [
  /^extensions\/(components|helpers)\/template\//,
  /^index$/,
  /^changelogs\/\d{4}-\d{2}-\d{2}-/,
  // A version folder keeps its page as changelogs/<X.Y.Z>/log.md; the index lists it, so no menu does.
  /^changelogs\/\d+\.\d+\.\d+\/log$/,
  // The route of the upgrade pages (changelogs/upgrade/[version].md), linked from each version's page.
  /^changelogs\/upgrade\/\[version\]$/,
  // The author skeleton, reached from no menu.
  /^changelogs\/template$/,
  // Written by `vulcan atlas api gen`; the sidebar group in config.mts lists them from the folder.
  /^references\/api\/(?!index$)/,
];

const config = await Bun.file(CONFIG).text();

const linked = new Set(
  [...config.matchAll(/link:\s*'([^']+)'/g)]
    .map((m) => {
      return m[1];
    })
    .filter((l) => {
      return !l.startsWith('http');
    })
    .map((l) => {
      return l.replace(/#.*$/, '').replace(/^\//, '').replace(/\/$/, '/index');
    }),
);

const pages: Array<string> = [];

const markdownFiles = new Glob('**/*.md').scan(CONTENT);

for await (const file of markdownFiles) {
  pages.push(file.replace(/\.md$/, ''));
}

const orphans = pages
  .filter((page) => {
    return !UNLISTED.some((pattern) => {
      return pattern.test(page);
    });
  })
  .filter((page) => {
    const asDirectory = page.endsWith('/index') ? page.slice(0, -'/index'.length) : null;

    return !linked.has(page) && !(asDirectory !== null && linked.has(asDirectory));
  });

const dead = [...new Set([...linked])].filter((link) => {
  const candidates = [link, `${link}/index`, link.replace(/\/index$/, '')];

  return !candidates.some((candidate) => {
    return pages.includes(candidate);
  });
});

const problems: Array<string> = [];

if (orphans.length > 0) {
  problems.push(`${orphans.length} page(s) no menu links to:\n  ${orphans.sort().join('\n  ')}`);
}

if (dead.length > 0) {
  problems.push(`${dead.length} menu link(s) with no page:\n  ${dead.sort().join('\n  ')}`);
}

if (problems.length > 0) {
  // Written synchronously: output still queued on a pipe is lost at `process.exit`.
  writeSync(
    2,
    `sidebar check FAILED\n\n${problems.join('\n\n')}\n\nAdd the entry to site/.vitepress/config.mts, or to UNLISTED if it is a template.\n`,
  );
  process.exit(1);
}

writeSync(
  1,
  `sidebar OK - ${pages.length} pages, ${linked.size} links, no orphan and no dead link\n`,
);
