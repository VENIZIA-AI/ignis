import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { withMermaid } from 'vitepress-plugin-mermaid';
import { lazyMermaid } from './lazy-mermaid.ts';
import { changelogPageData } from './theme/shared/changelog-entries.ts';
import { writeChangelogFeed } from './theme/shared/changelog-loader.ts';
import { venziaCodeTheme } from './theme/shared/code-theme.ts';
import { WikiTheme } from './theme/shared/wiki-theme.ts';

// The colours of the wiki are the project's resolved theme, as `vulcan project sync` wrote it to the manifest.
const THEME = WikiTheme.read({
  manifest: new URL('../../../../.agents/vulcan.manifest.json', import.meta.url).pathname,
});
const ACCENT_2 = '#d98e6a';

// ── API reference pages: written by `vulcan atlas api gen`, one per package entry; none before the first run ──
const apiReferenceItems = (): DefaultTheme.SidebarItem[] => {
  const directory = join(dirname(fileURLToPath(import.meta.url)), '../../content/references/api');

  if (!existsSync(directory)) {
    return [];
  }

  return readdirSync(directory)
    .filter((file) => {return file.endsWith('.md') && file !== 'index.md'})
    .map((file) => {
      const title = readFileSync(join(directory, file), 'utf8').match(/^title: "?([^"\n]+)"?$/m)?.[1];

      return { text: title ?? file.replace(/\.md$/, ''), link: `/references/api/${file.replace(/\.md$/, '')}` };
    })
    .sort((a, b) => {return a.text.localeCompare(b.text)});
};

// ── Sidebar: Core API ──
// Shown for: /references/, /references/base/*, /references/configuration/*, /references/utilities/*
const coreApiSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: 'Core API',
    items: [
      { text: 'Overview', link: '/references/' },
      { text: '⚡ Quick Reference', link: '/references/quick-reference' },
    ],
  },
  {
    text: 'Exports by package',
    collapsed: true,
    items: [{ text: 'Overview', link: '/references/api/' }, ...apiReferenceItems()],
  },
  {
    text: 'Configuration',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/references/configuration/' },
      { text: 'Environment Variables', link: '/references/configuration/environment-variables' },
    ],
  },
  {
    text: 'Base Abstractions',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/references/base/' },
      { text: 'Application', link: '/references/base/application' },
      {
        text: 'Artifact Registration',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/references/base/bootstrapping' },
          { text: 'Artifact Index & Groups', link: '/references/base/bootstrapping/artifact-index' },
          { text: 'Scanner, Plugins & Build Stamp', link: '/references/base/bootstrapping/generator' },
          { text: 'Boot Checks & Counting', link: '/references/base/bootstrapping/boot-checks' },
        ],
      },
      { text: 'Components', link: '/references/base/components' },
      {
        text: 'Controllers',
        collapsed: true,
        items: [
          { text: 'REST Overview', link: '/references/base/controllers' },
          { text: 'Route Definitions & Responses', link: '/references/base/controllers/route-definitions' },
          { text: 'CRUD Controller Factory', link: '/references/base/controllers/crud-controller-factory' },
          { text: 'Controller Types', link: '/references/base/controllers/key-types' },
          { text: 'gRPC', link: '/references/base/grpc-controllers' },
        ],
      },
      { text: 'Dependency Injection', link: '/references/base/dependency-injection' },
      { text: 'Middlewares', link: '/references/base/middlewares' },
      {
        text: 'Models & Enrichers',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/references/base/models' },
          {
            text: 'Models Reference',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/references/base/models-reference' },
              {
                text: 'Decorators & Entities',
                link: '/references/base/models-reference/decorators-and-entities',
              },
              { text: 'Model Factory', link: '/references/base/models-reference/model-factory' },
              {
                text: 'Hidden Properties',
                link: '/references/base/models-reference/hidden-properties',
              },
              { text: 'Enrichers', link: '/references/base/models-reference/enrichers' },
              {
                text: 'Types & Utilities',
                link: '/references/base/models-reference/types-and-utilities',
              },
            ],
          },
        ],
      },
      { text: 'Providers', link: '/references/base/providers' },
      { text: 'Connectors', link: '/references/base/connectors' },
      {
        text: 'DataSources',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/references/base/datasources' },
          { text: 'Full Reference', link: '/references/base/datasources-reference' },
        ],
      },
      { text: 'Secrets & Vault', link: '/references/base/secrets' },
      {
        text: 'Repositories',
        collapsed: false,
        items: [
          { text: 'Overview', link: '/references/base/repositories/' },
          { text: 'SoftDeletableRepository', link: '/references/base/repositories/soft-deletable' },
          { text: 'Relations & Includes', link: '/references/base/repositories/relations' },
          {
            text: 'Advanced Features',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/references/base/repositories/advanced' },
              {
                text: 'Locking & Read Retry',
                link: '/references/base/repositories/advanced/locking-and-read-retry',
              },
              {
                text: 'Bulk & Nested Updates',
                link: '/references/base/repositories/advanced/bulk-and-nested-updates',
              },
              {
                text: 'Return Types & Debugging',
                link: '/references/base/repositories/advanced/return-types-and-debugging',
              },
            ],
          },
        ],
      },
      {
        text: 'Filter System',
        collapsed: false,
        items: [
          { text: 'Overview', link: '/references/base/filter-system/' },
          { text: 'Operators', link: '/references/base/filter-system/operators' },
          { text: 'JSON Filtering', link: '/references/base/filter-system/json-filtering' },
          {
            text: 'Fields, Order & Pagination',
            link: '/references/base/filter-system/fields-order-pagination',
          },
          { text: 'Default Filter', link: '/references/base/filter-system/default-filter' },
          { text: 'Application Usage', link: '/references/base/filter-system/application-usage' },
          { text: 'Use Cases', link: '/references/base/filter-system/use-cases' },
          { text: 'Tips & Edge Cases', link: '/references/base/filter-system/tips' },
        ],
      },
      { text: 'Services', link: '/references/base/services' },
    ],
  },
  {
    text: 'Utilities',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/references/utilities/' },
      { text: 'Duration', link: '/references/utilities/duration' },
      { text: 'JSX', link: '/references/utilities/jsx' },
      { text: 'Module', link: '/references/utilities/module' },
      { text: 'Parse', link: '/references/utilities/parse' },
      { text: 'Performance', link: '/references/utilities/performance' },
      { text: 'Promise', link: '/references/utilities/promise' },
      { text: 'Request', link: '/references/utilities/request' },
      { text: 'Retry', link: '/references/utilities/retry' },
      { text: 'Schema', link: '/references/utilities/schema' },
      { text: 'Statuses', link: '/references/utilities/statuses' },
    ],
  },
];

// ── Sidebar: Extensions ──
// Shown for: /extensions/components/*, /extensions/helpers/*, /extensions/atlas/*
const extensionsSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: 'Extensions',
    items: [{ text: 'Overview', link: '/extensions/' }],
  },
  {
    text: 'Components',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/extensions/components/' },
      {
        text: 'Authentication',
        collapsed: true,
        items: [
          { text: 'Setup & Configuration', link: '/extensions/components/authentication/' },
          { text: 'Usage & Examples', link: '/extensions/components/authentication/usage' },
          { text: 'API Reference', link: '/extensions/components/authentication/api' },
          { text: 'Error Reference', link: '/extensions/components/authentication/errors' },
        ],
      },
      {
        text: 'Authorization',
        collapsed: true,
        items: [
          { text: 'Getting Started', link: '/extensions/components/authorization/getting-started' },
          { text: 'Setup & Configuration', link: '/extensions/components/authorization/' },
          { text: 'Usage & Examples', link: '/extensions/components/authorization/usage' },
          { text: 'API Reference', link: '/extensions/components/authorization/api' },
          { text: 'Error Reference', link: '/extensions/components/authorization/errors' },
        ],
      },
      { text: 'Health Check', link: '/extensions/components/health-check' },
      { text: 'Server Info', link: '/extensions/components/server-info' },
      {
        text: 'Mail',
        collapsed: true,
        items: [
          { text: 'Setup & Configuration', link: '/extensions/components/mail/' },
          { text: 'Usage & Examples', link: '/extensions/components/mail/usage' },
          { text: 'API Reference', link: '/extensions/components/mail/api' },
          { text: 'Error Reference', link: '/extensions/components/mail/errors' },
        ],
      },
      { text: 'Request Tracker', link: '/extensions/components/request-tracker' },
      {
        text: 'Socket.IO',
        collapsed: true,
        items: [
          { text: 'Setup & Configuration', link: '/extensions/components/socket-io/' },
          { text: 'Usage & Examples', link: '/extensions/components/socket-io/usage' },
          { text: 'API Reference', link: '/extensions/components/socket-io/api' },
          { text: 'Error Reference', link: '/extensions/components/socket-io/errors' },
        ],
      },
      {
        text: 'Static Asset',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/components/static-asset/' },
          { text: 'Getting Started', link: '/extensions/components/static-asset/getting-started' },
          { text: 'Server Upload', link: '/extensions/components/static-asset/server-upload' },
          { text: 'Direct Upload', link: '/extensions/components/static-asset/direct-upload' },
          { text: 'Security', link: '/extensions/components/static-asset/security' },
          { text: 'Usage & Examples', link: '/extensions/components/static-asset/usage' },
          { text: 'Configuration Reference', link: '/extensions/components/static-asset/api' },
          { text: 'Error Reference', link: '/extensions/components/static-asset/errors' },
          { text: 'Migration', link: '/extensions/components/static-asset/migration' },
        ],
      },
      { text: 'API Reference', link: '/extensions/components/api-reference' },
      {
        text: 'WebSocket',
        collapsed: true,
        items: [
          { text: 'Setup & Configuration', link: '/extensions/components/websocket/' },
          { text: 'Usage & Examples', link: '/extensions/components/websocket/usage' },
          { text: 'API Reference', link: '/extensions/components/websocket/api' },
          { text: 'Error Reference', link: '/extensions/components/websocket/errors' },
        ],
      },
    ],
  },
  {
    text: 'Helpers',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/extensions/helpers/' },
      { text: 'Cron', link: '/extensions/helpers/cron/' },
      {
        text: 'Crypto',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/crypto/' },
          { text: 'Full Reference', link: '/extensions/helpers/crypto/reference' },
        ],
      },
      { text: 'Environment', link: '/extensions/helpers/env/' },
      {
        text: 'Error',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/error/' },
          { text: 'Shapes & Middleware', link: '/extensions/helpers/error/shapes' },
          { text: 'Common Tasks', link: '/extensions/helpers/error/tasks' },
        ],
      },
      {
        text: 'Inversion (DI)',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/inversion/' },
          { text: 'Full Reference', link: '/extensions/helpers/inversion/reference' },
        ],
      },
      { text: 'Redaction', link: '/extensions/helpers/redaction/' },
      {
        text: 'Logger',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/logger/' },
          {
            text: 'Reference',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/extensions/helpers/logger/reference' },
              {
                text: 'Levels & Scopes',
                link: '/extensions/helpers/logger/reference/levels-and-scopes',
              },
              { text: 'Formatting', link: '/extensions/helpers/logger/reference/formatting' },
              { text: 'Transports', link: '/extensions/helpers/logger/reference/transports' },
              {
                text: 'High-Frequency',
                link: '/extensions/helpers/logger/reference/high-frequency',
              },
              {
                text: 'Debug & Env',
                link: '/extensions/helpers/logger/reference/debug-and-env',
              },
              {
                text: 'Troubleshooting',
                link: '/extensions/helpers/logger/reference/troubleshooting',
              },
            ],
          },
          { text: 'HfLogger Guide', link: '/extensions/helpers/logger/hf-logger' },
          { text: 'Pino Provider', link: '/extensions/helpers/logger/pino' },
        ],
      },
      {
        text: 'Network',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/network/' },
          { text: 'Full Reference', link: '/extensions/helpers/network/api' },
        ],
      },
      {
        text: 'Kafka',
        collapsed: true,
        items: [
          { text: 'Overview & Fundamentals', link: '/extensions/helpers/kafka/' },
          { text: 'Producer', link: '/extensions/helpers/kafka/producer' },
          { text: 'Consumer', link: '/extensions/helpers/kafka/consumer' },
          { text: 'Admin', link: '/extensions/helpers/kafka/admin' },
          { text: 'Schema Registry', link: '/extensions/helpers/kafka/schema-registry' },
          {
            text: 'Compiling to a Single Binary',
            link: '/extensions/helpers/kafka/compile-binary',
          },
          { text: 'Examples & Troubleshooting', link: '/extensions/helpers/kafka/examples' },
        ],
      },
      {
        text: 'Queue',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/queue/' },
          { text: 'Full Reference', link: '/extensions/helpers/queue/reference' },
        ],
      },
      {
        text: 'Redis',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/redis/' },
          { text: 'Full Reference', link: '/extensions/helpers/redis/reference' },
        ],
      },
      {
        text: 'Socket.IO',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/socket-io/' },
          { text: 'Full Reference', link: '/extensions/helpers/socket-io/api' },
        ],
      },
      {
        text: 'Storage',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/storage/' },
          { text: 'Full Reference', link: '/extensions/helpers/storage/api' },
        ],
      },
      { text: 'Numeric', link: '/extensions/helpers/numeric/' },
      { text: 'Temporal', link: '/extensions/helpers/temporal/' },
      {
        text: 'Types',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/types/' },
          { text: 'Full Reference', link: '/extensions/helpers/types/reference' },
        ],
      },
      { text: 'UID', link: '/extensions/helpers/uid/' },
      {
        text: 'WebSocket',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/websocket/' },
          { text: 'Full Reference', link: '/extensions/helpers/websocket/api' },
        ],
      },
      {
        text: 'Worker Thread',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/extensions/helpers/worker-thread/' },
          { text: 'Full Reference', link: '/extensions/helpers/worker-thread/reference' },
        ],
      },
    ],
  },
  {
    text: 'Atlas',
    collapsed: false,
    items: [{ text: 'Overview', link: '/extensions/atlas/' }],
  },
];

/** Removed pages, by the file their old address served, to the page that holds the content now. */
const REDIRECTS: Record<string, string> = {
  '/references/base/filter-system/array-operators.html':
    '/references/base/filter-system/operators#array-operators-postgresql-only',
  '/references/base/filter-system/comparison-operators.html':
    '/references/base/filter-system/operators#comparison-operators',
  '/references/base/filter-system/list-operators.html':
    '/references/base/filter-system/operators#list-operators',
  '/references/base/filter-system/logical-operators.html':
    '/references/base/filter-system/operators#logical-operators',
  '/references/base/filter-system/null-operators.html':
    '/references/base/filter-system/operators#null-operators',
  '/references/base/filter-system/pattern-matching.html':
    '/references/base/filter-system/operators#pattern-matching-operators',
  '/references/base/filter-system/range-operators.html':
    '/references/base/filter-system/operators#range-operators',
  '/references/base/filter-system/quick-reference.html': '/references/base/filter-system/operators',
  '/extensions/helpers/secrets/index.html': '/guides/core-concepts/secrets-vault',
  '/references/utilities/statuses-reference.html': '/references/utilities/statuses',
  '/references/utilities/jsx-reference.html': '/references/utilities/jsx',
};

/** Writes a page at each removed address that sends the reader on; GitHub Pages has no server redirects. */
const writeRedirects = (opts: { outDir: string }) => {
  for (const [from, to] of Object.entries(REDIRECTS)) {
    const file = join(opts.outDir, from);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `<!doctype html><meta charset="utf-8"><title>Page moved</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}"><a href="${to}">This page moved</a>\n`,
    );
  }
};

// https://vitepress.dev/reference/site-config
const config = defineConfig({
  base: '/',
  appearance: 'dark',
  // A version folder keeps its page as changelogs/<X.Y.Z>/log.md; the site serves it at /changelogs/<X.Y.Z>, and the
  // upgrade page of a version (changelogs/upgrade/[version].md) at /changelogs/<X.Y.Z>/upgrade.
  rewrites: {
    'changelogs/:version/log.md': 'changelogs/:version.md',
    'changelogs/upgrade/:version.md': 'changelogs/:version/upgrade.md',
  },
  transformPageData: (pageData) => {return changelogPageData({ pageData })},
  markdown: {
    // The code windows are dark in both themes (theme/shared/tokens.css), so one dark theme serves both: the
    // shared theme built from the accent on dark of the manifest theme (the value of --accent-on-dark).
    theme: venziaCodeTheme({ accent: THEME.dark.accent ?? '' }),
  },
  srcDir: '../content',
  outDir: './.vitepress/dist',
  srcExclude: ['**/template/**'],
  // Published changelog pages keep their links to removed pages; `REDIRECTS` serves them.
  ignoreDeadLinks: Object.keys(REDIRECTS).map((path) => {
    return path.replace(/(\/index)?\.html$/, '');
  }),
  title: 'IGNIS',
  // The changelog feed (RSS 2.0) is written next to the pages; the changelog has no sidebar, its index is the way in.
  buildEnd: async (siteConfig) => {
    writeRedirects({ outDir: siteConfig.outDir });

    await writeChangelogFeed({
      outDir: siteConfig.outDir,
      site: {
        title: 'IGNIS changelog',
        description: 'What changed in IGNIS, who is affected and what to do about it.',
        siteUrl: 'https://ignis.venizia.ai',
      },
    });
  },
  description: 'A TypeScript Server Infrastructure with Hono Framework',
  head: [
    WikiTheme.head({ theme: THEME, accent2: ACCENT_2 }),
    // The home page and its terminal hide their reveal states only under this class, set before first paint.
    ['script', {}, "document.documentElement.classList.add('js');"],
    // Favicon + PWA
    [
      'link',
      {
        rel: 'alternate',
        type: 'application/rss+xml',
        title: 'IGNIS changelog',
        href: '/changelog.xml',
      },
    ],
    ['link', { rel: 'icon', href: '/logo.svg' }],
    ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
    ['link', { rel: 'manifest', href: '/site.webmanifest' }],
    // Open Graph
    ['meta', { property: 'og:type', content: 'website' }],
    [
      'meta',
      {
        property: 'og:title',
        content: 'IGNIS - Focus on business value. IGNIS holds the discipline.',
      },
    ],
    [
      'meta',
      {
        property: 'og:description',
        content:
          'Controllers, services and repositories, connected by dependency injection. Validation and API docs come from the same code.',
      },
    ],
    ['meta', { property: 'og:image', content: '/og-image.png' }],
    ['meta', { property: 'og:url', content: 'https://ignis.venizia.ai/' }],
    // Twitter / X card
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    [
      'meta',
      {
        name: 'twitter:title',
        content: 'IGNIS - Focus on business value. IGNIS holds the discipline.',
      },
    ],
    [
      'meta',
      {
        name: 'twitter:description',
        content:
          'Controllers, services and repositories, connected by dependency injection. Validation and API docs come from the same code.',
      },
    ],
    ['meta', { name: 'twitter:image', content: '/og-image.png' }],
  ],
  vite: {
    plugins: [lazyMermaid()],
    // mermaid pulls in dayjs/esm, whose extensionless imports break Node's native ESM resolver during
    // SSR. Bundle them through Vite (noExternal) so Vite's resolver handles the resolution.
    ssr: { noExternal: ['vitepress-plugin-mermaid', 'mermaid', 'dayjs'] },
    // mermaid is a dependency of the plugin, not of the wiki, so it is named through the plugin. Without the
    // pre-bundle the dev server serves dayjs's CommonJS file as it is, and no diagram renders.
    optimizeDeps: { include: ['vitepress-plugin-mermaid > mermaid'] },
    build: {
      target: 'es2022',
      // Above the largest chunk, a generated API reference page, so the warning only fires for
      // unexpected growth.
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              // Split Vue core
              if (id.includes('@vue/')) {
                return 'vue-vendor';
              }
            }
          },
        },
      },
    },
  },
  themeConfig: {
    // The guide to moving an app between releases is VULCAN's (`vulcan migrate plan`): one home, linked from here.
    migrateGuide: 'https://vulcan.venizia.ai/guides/core-concepts/migrate-between-releases',
    logo: '/logo.svg',
    nav: [
      { text: 'Guide', link: '/guides/' },
      { text: 'Core API', link: '/references/' },
      { text: 'Extensions', link: '/extensions/' },
      { text: 'Best Practices', link: '/best-practices/' },
      { text: 'Changelog', link: '/changelogs/' },
    ],

    sidebar: {
      '/best-practices/': [
        {
          text: 'Best Practices',
          items: [{ text: 'Overview', link: '/best-practices/' }],
        },
        {
          text: 'Foundation',
          collapsed: false,
          items: [
            { text: 'Architectural Patterns', link: '/best-practices/architectural-patterns' },
            { text: 'Architecture Decisions', link: '/best-practices/architecture-decisions' },
          ],
        },
        {
          text: 'Development',
          collapsed: false,
          items: [
            {
              text: 'Code Style Standards',
              collapsed: true,
              items: [
                { text: 'Overview', link: '/best-practices/code-style-standards/' },
                {
                  text: 'Tooling',
                  link: '/best-practices/code-style-standards/tooling',
                  collapsed: true,
                  items: [
                    { text: 'Lint and format', link: '/best-practices/code-style-standards/tooling/lint' },
                    { text: 'devz', link: '/best-practices/code-style-standards/tooling/devz' },
                    { text: 'Codemods', link: '/best-practices/code-style-standards/tooling/codemods' },
                    { text: 'Frontend', link: '/best-practices/code-style-standards/tooling/frontend' },
                    { text: 'TypeScript', link: '/best-practices/code-style-standards/tooling/typescript' },
                  ],
                },
                {
                  text: 'Naming Conventions',
                  link: '/best-practices/code-style-standards/naming-conventions',
                },
                { text: 'Type Safety', link: '/best-practices/code-style-standards/type-safety' },
                {
                  text: 'Function Patterns',
                  link: '/best-practices/code-style-standards/function-patterns',
                },
                {
                  text: 'Route Definitions',
                  link: '/best-practices/code-style-standards/route-definitions',
                },
                {
                  text: 'Constants & Config',
                  link: '/best-practices/code-style-standards/constants-configuration',
                },
                { text: 'Control Flow', link: '/best-practices/code-style-standards/control-flow' },
                { text: 'Async Style', link: '/best-practices/code-style-standards/async-style' },
                {
                  text: 'Advanced Patterns',
                  link: '/best-practices/code-style-standards/advanced-patterns',
                },
                {
                  text: 'Documentation (JSDoc)',
                  link: '/best-practices/code-style-standards/documentation',
                },
              ],
            },
            { text: 'Data Modeling', link: '/best-practices/data-modeling' },
            { text: 'API Usage Examples', link: '/best-practices/api-usage-examples' },
          ],
        },
        {
          text: 'Quality',
          collapsed: false,
          items: [
            { text: 'Testing Strategies', link: '/best-practices/testing-strategies' },
            { text: 'Error Handling', link: '/best-practices/error-handling' },
            { text: 'Common Pitfalls', link: '/best-practices/common-pitfalls' },
            { text: 'Troubleshooting Tips', link: '/best-practices/troubleshooting-tips' },
          ],
        },
        {
          text: 'Production',
          collapsed: false,
          items: [
            { text: 'Security Guidelines', link: '/best-practices/security-guidelines' },
            { text: 'Performance Optimization', link: '/best-practices/performance-optimization' },
            { text: 'Deployment Strategies', link: '/best-practices/deployment-strategies' },
          ],
        },
        {
          text: 'Contributing',
          collapsed: true,
          items: [{ text: 'Contribution Workflow', link: '/best-practices/contribution-workflow' }],
        },
      ],
      '/guides/': [
        {
          text: 'Get Started',
          items: [
            { text: 'Overview', link: '/guides/' },
            { text: 'Philosophy', link: '/guides/get-started/philosophy' },
            { text: 'Setup', link: '/guides/get-started/setup' },
            { text: '5-Minute Quickstart', link: '/guides/get-started/5-minute-quickstart' },
          ],
        },
        {
          text: 'Tutorials',
          items: [
            { text: 'Complete Installation', link: '/guides/tutorials/complete-installation' },
            { text: 'Building a CRUD API', link: '/guides/tutorials/building-a-crud-api' },
            { text: 'E-commerce API', link: '/guides/tutorials/ecommerce-api' },
            { text: 'Real-Time Chat', link: '/guides/tutorials/realtime-chat' },
            { text: 'Testing', link: '/guides/tutorials/testing' },
          ],
        },
        {
          text: 'Scenarios',
          items: [
            { text: 'Overview', link: '/guides/scenarios/' },
            { text: 'Add a CRUD Resource', link: '/guides/scenarios/add-a-crud-resource' },
            { text: 'Change the Schema', link: '/guides/scenarios/change-the-schema' },
            { text: 'Require Sign-In', link: '/guides/scenarios/require-sign-in' },
            { text: 'Run Background Work', link: '/guides/scenarios/run-background-work' },
            { text: 'Call Another Service', link: '/guides/scenarios/call-another-service' },
            { text: 'Get Ready for Production', link: '/guides/scenarios/get-ready-for-production' },
            { text: 'Upgrade IGNIS', link: '/guides/scenarios/upgrade-ignis' },
          ],
        },
        {
          text: 'Core Concepts',
          items: [
            {
              text: 'Application',
              collapsed: true,
              items: [
                { text: 'Overview', link: '/guides/core-concepts/application/' },
                {
                  text: 'Registering Artifacts',
                  link: '/guides/core-concepts/application/bootstrapping',
                },
                { text: 'Graceful Shutdown', link: '/guides/core-concepts/application/shutdown' },
                { text: 'Compiled Binary', link: '/guides/core-concepts/application/compiled-binary' },
                { text: 'Stamping A Build', link: '/guides/core-concepts/application/build-info' },
              ],
            },
            {
              text: 'Controllers',
              collapsed: true,
              items: [{ text: 'REST', link: '/guides/core-concepts/rest-controllers' }],
            },
            {
              text: 'gRPC',
              collapsed: true,
              items: [
                { text: 'Overview', link: '/guides/core-concepts/grpc-controllers' },
                { text: 'Build a Service', link: '/guides/core-concepts/grpc/build-a-service' },
                { text: 'Ports and Protocols', link: '/guides/core-concepts/grpc/ports' },
                { text: 'Call Kinds and Streaming', link: '/guides/core-concepts/grpc/call-kinds' },
                { text: 'Authentication', link: '/guides/core-concepts/grpc/authentication' },
                { text: 'Configuration and Limits', link: '/guides/core-concepts/grpc/configuration' },
                { text: 'TLS', link: '/guides/core-concepts/grpc/tls' },
                { text: 'Errors', link: '/guides/core-concepts/grpc/errors' },
                { text: 'Deadlines and Timeouts', link: '/guides/core-concepts/grpc/deadlines-and-timeouts' },
                { text: 'Shutdown', link: '/guides/core-concepts/grpc/shutdown' },
                { text: 'Bun Limits', link: '/guides/core-concepts/grpc/bun-limits' },
                { text: 'Testing', link: '/guides/core-concepts/grpc/testing' },
                { text: 'Troubleshooting', link: '/guides/core-concepts/grpc/troubleshooting' },
              ],
            },
            { text: 'Dependency Injection', link: '/guides/core-concepts/dependency-injection' },
            {
              text: 'Components',
              collapsed: true,
              items: [
                { text: 'Overview', link: '/guides/core-concepts/components' },
                { text: 'Creating Components', link: '/guides/core-concepts/components-guide' },
              ],
            },
            { text: 'Services', link: '/guides/core-concepts/services' },
            { text: 'Execution Frames', link: '/guides/core-concepts/execution' },
            { text: 'Hono 5', link: '/guides/core-concepts/hono-5' },
            { text: 'Secrets & Vault', link: '/guides/core-concepts/secrets-vault' },
            {
              text: 'Browser and Web Worker',
              link: '/guides/core-concepts/browser-and-web-worker',
            },
            {
              text: 'Persistent Layer',
              collapsed: true,
              items: [
                { text: 'Overview', link: '/guides/core-concepts/persistent/' },
                { text: 'Models', link: '/guides/core-concepts/persistent/models' },
                {
                  text: 'Model Settings',
                  link: '/guides/core-concepts/persistent/model-settings',
                },
                { text: 'DataSources', link: '/guides/core-concepts/persistent/datasources' },
                { text: 'Repositories', link: '/guides/core-concepts/persistent/repositories' },
                { text: 'Transactions', link: '/guides/core-concepts/persistent/transactions' },
                {
                  text: 'Postgres Drivers & Supabase',
                  link: '/guides/core-concepts/persistent/postgres-drivers',
                },
                { text: 'PGlite', link: '/guides/core-concepts/persistent/pglite' },
                { text: 'SQLite', link: '/guides/core-concepts/persistent/sqlite' },
                { text: 'Raw SQL Engines', link: '/guides/core-concepts/persistent/raw-sql' },
                {
                  text: 'Search & Typesense',
                  link: '/guides/core-concepts/persistent/search-typesense',
                },
                {
                  text: 'Search & Meilisearch',
                  link: '/guides/core-concepts/persistent/search-meilisearch',
                },
              ],
            },
          ],
        },
        {
          text: 'Reference',
          collapsed: true,
          items: [{ text: 'Glossary', link: '/guides/reference/glossary' }],
        },
        {
          text: 'Migrations',
          collapsed: true,
          items: [
            {
              text: 'Unified Connectors (downstream upgrade)',
              link: '/guides/migrations/unified-connectors-migration',
            },
            {
              text: 'Scoped RBAC (from DrizzleCasbinAdapter)',
              link: '/guides/migrations/scoped-rbac-migration',
            },
            {
              text: 'Redis Helper API (rename + camelCase)',
              link: '/guides/migrations/redis-helpers-migration',
            },
            {
              text: 'Boot API removal (downstream upgrade)',
              link: '/guides/migrations/boot-api-removal-migration',
            },
          ],
        },
      ],

      // ── Core API: reuse the same sidebar for all sub-paths ──
      '/references/base/': coreApiSidebar,
      '/references/configuration/': coreApiSidebar,
      '/references/utilities/': coreApiSidebar,
      '/references/quick-reference': coreApiSidebar,
      '/references/': coreApiSidebar, // catch-all for /references/ index

      // ── Extensions: reuse the same sidebar for all sub-paths ──
      '/extensions/': extensionsSidebar,
      '/extensions/components/': extensionsSidebar,
      '/extensions/helpers/': extensionsSidebar,
      '/extensions/atlas/': extensionsSidebar,
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/VENIZIA-AI/ignis' },
    ],
  },
});

export default withMermaid(config);
