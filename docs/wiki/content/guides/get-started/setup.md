---
title: Setup
description: Install Bun, optionally install PostgreSQL, and configure VS Code for IGNIS development.
difficulty: beginner
---

# Set Up Your Development Environment

Install Bun, optionally install PostgreSQL, and configure VS Code. On Windows, run every command below inside WSL2 (`wsl --install`).

| Tool | Version | Required | Notes |
|---|---|---|---|
| **Bun** | >= 1.5 | Yes | `ServerApplication.start()` throws on Node, Deno, or older Bun; IGNIS never uses npm, yarn, or pnpm |
| **PostgreSQL** | Any supported version | CRUD tutorial only | [PGlite](../core-concepts/persistent/pglite) and [SQLite](../core-concepts/persistent/sqlite) need no server |
| **VS Code** | Latest | Optional | Inline linting with the Oxc extension |

## Step 1: Install Bun

```bash
curl -fsSL https://bun.sh/install | bash
bun --version
```

Confirm `1.5` or higher. If `bun` is not found, add `export BUN_INSTALL="$HOME/.bun"` and `export PATH="$BUN_INSTALL/bin:$PATH"` to `~/.bashrc` (or `~/.zshrc`) and reload your shell.

## Step 2: Install PostgreSQL (for the CRUD tutorial)

Skip this step if you only run the quickstart, or use [PGlite](../core-concepts/persistent/pglite) or [SQLite](../core-concepts/persistent/sqlite).

**macOS (Homebrew, PostgreSQL 18; any supported version works):**

```bash
brew install postgresql@18
brew services start postgresql@18
psql postgres -c "CREATE DATABASE my_app_db;"
```

**Ubuntu / Debian (or WSL2):**

```bash
sudo apt-get update && sudo apt-get install postgresql
sudo service postgresql start
sudo -u postgres psql -c "CREATE DATABASE my_app_db;"
```

On native Windows, use the installer from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/).

## Step 3: Configure VS Code (optional)

```bash
code --install-extension oxc.oxc-vscode
code --install-extension usernamehw.errorlens
code --install-extension humao.rest-client
```

Add `.vscode/settings.json` inside your project folder:

```json
{
  "oxc.configPath": ".configs/linters/oxlint.config.ts",
  "oxc.typeAware": true
}
```

The extension reads `oxlint.config.ts` and ignores `lint.toml`, so rules added only in `lint.toml` appear only when running `bun lint`.

## Verify

```bash
bun --version
psql my_app_db -c "SELECT 1;"
```

Run `psql` only if you installed PostgreSQL (prefix with `sudo -u postgres` on Linux).

## See also

- [5-Minute Quickstart](./5-minute-quickstart)
- [Complete Installation](../tutorials/complete-installation)
