---
title: Atlas
description: Query the IGNIS wiki, changelogs, symbols, and releases through the @venizia/vulcan-atlas MCP server.
---

# Atlas

Want an AI coding agent to look up real IGNIS APIs instead of guessing from memory? Atlas is an MCP server that searches the wiki, changelogs, exported symbols, and package releases.

`@venizia/ignis-atlas` is deprecated. Use `@venizia/vulcan-atlas` instead.

## Setup

Add `@venizia/vulcan-atlas` to your MCP client configuration and pin its version:

```json
{
  "mcpServers": {
    "atlas": {
      "command": "bun",
      "args": ["x", "@venizia/vulcan-atlas@<version>", "mcp"]
    }
  }
}
```

This runs the packaged npm snapshot. Inside a repository with VULCAN installed locally, run the linked binary directly so no package is fetched and `$PATH` is not searched:

```bash
bun node_modules/.bin/vulcan atlas mcp --root .
```

> [!WARNING] Never run bare bunx vulcan
> Unscoped binary names like `vulcan` can resolve to unrelated npm packages. Always invoke `bun node_modules/.bin/vulcan` locally or the scoped `@venizia/vulcan-atlas` package with a pinned version.

## Tools

| Tool | What it does |
|---|---|
| `search` | Finds sections by keyword across `all`, `wiki`, `changelog`, or `knowledge` |
| `get` | Reads one full section by the citation `id` returned from `search` |
| `symbol` | Returns an exported symbol's package, import path, kind, signature, and source line |
| `version` | Compares installed `@venizia/*` packages against the newest known versions |
| `changes` | Lists changelog entries between two package versions or two dates |

Every `search` hit returns a citation ID (`wiki:<path>#<anchor>`, `changelog:<slug>#<anchor>`, or `okf:<path>#<anchor>`) that you pass to `get`.
