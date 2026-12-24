---
title: Kafka - Compiling to a Single Binary
description: PlatformaticKafkaPlugin.build() Bun bundler plugins required when compiling a Kafka app with bun build --compile
difficulty: advanced
---

# Compiling to a Single Binary

Why does a Kafka app that runs fine under `bun run` crash before boot after `bun build --compile`? Like packing a lunchbox that still tries to grab a fork from your kitchen drawer, `@platformatic/kafka` reads a `.wasm` file from disk and resolves select dependencies through `createRequire`, neither of which exists inside a standalone binary.

Register `PlatformaticKafkaPlugin.build()` whenever a compiled app imports `@venizia/ignis-helpers/kafka`. Running from source (`bun run`) or compiling apps without Kafka helpers does not need these plugins.

## Build script setup

The CLI `bun build --compile` cannot register plugins; compile from a Bun script instead:

```typescript
// .configs/builders/compile.ts
import { PlatformaticKafkaPlugin } from '@venizia/ignis-helpers/kafka';

const built = await Bun.build({
  entrypoints: ['./dist/index.js'],
  target: 'bun',
  minify: { whitespace: true, syntax: true },
  sourcemap: 'linked',
  compile: {
    target: 'bun-linux-x64',
    outfile: './dist/bin',
  },
  plugins: PlatformaticKafkaPlugin.build(),
});

if (!built.success) {
  console.error(built.logs);
  process.exit(1);
}
```

```json
{
  "scripts": {
    "compile": "bun .configs/builders/compile.ts"
  }
}
```

## The two startup crashes

Both fire while loading modules, before IGNIS boots or runs any error handler:

| Crash | Cause | Plugin (`PlatformaticKafkaPlugin.*`) |
|---|---|---|
| `ENOENT: ... open '/$bunfs/dist/native.wasm'` | `@platformatic/wasm-utils` reads `native.wasm` via `readFileSync`; `compile` embeds JS only | `buildWASM()` - redirects to `@platformatic/wasm-utils/bundled` (base64 inline, ~76 KB) |
| `Cannot find module 'mnemonist/lru-cache.js'` | Module-scope `createRequire` calls inside `@platformatic/kafka` are invisible to the bundler | `buildRequire()` - hoists module-scope `require()` to static imports (skips optional peers `protobufjs` and `@node-rs/crc32`) |

`PlatformaticKafkaPlugin.build()` returns `[buildWASM(), buildRequire()]`. Register `build()` on every version of `@platformatic/kafka`: `buildWASM()` is always required, and `buildRequire()` becomes a no-op when no module-scope `require()` exists.

| `@platformatic/kafka` version | Module-scope `require()` | Without `buildRequire()` |
|---|---|---|
| `2.14` - `2.16` | None | Boots |
| `2.17` - `2.20` | `mnemonist/lru-cache.js` | Crashes at boot |
| `2.21+` | `mnemonist/lru-cache.js` (wrapped fallback) | Boots |

## Verifying

```bash
./dist/bin
grep -ac 'native.wasm' ./dist/bin         # 0
grep -ac 'mnemonist/lru-cache' ./dist/bin # 0 (on @platformatic/kafka 2.17-2.20, minified)
```

Unresolvable specifiers fail at build time (`built.success === false`), and both plugins resolve relative to the importing file so hoisted and isolated `node_modules` layouts both work.

## See also

- [Kafka Overview](./) - the four Kafka helpers
- [Schema Registry](./schema-registry) - schema module loaded by `@platformatic/kafka`
- [Examples & Troubleshooting](./examples) - runtime Kafka connection and config errors
