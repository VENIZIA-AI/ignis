# IDE integration

`bun lint` is the reference: what it reports is what CI reports. An editor extension is optional.

## VS Code

**Recommended extension:** Oxc (`oxc.oxc-vscode`).

**`.vscode/settings.json`:**
```json
{
  "oxc.configPath": ".configs/linters/oxlint.config.ts",
  "oxc.typeAware": true,
  "typescript.preferences.importModuleSpecifier": "relative"
}
```

The extension reads an oxlint config file, not `lint.toml`, so it shows the rules of the preset and not the rules, plugins and overrides your `lint.toml` adds; trust `bun lint` over what the editor shows. Point `oxc.configPath` at your `.configs/linters/oxlint.config.ts`. The path resolves against the folder VS Code opened: open the project folder itself. The editor has no `bun fmt` hook of its own here: run `bun fmt`.

## WebStorm / IntelliJ

Run `bun lint` and `bun fmt` through the `lint`, `lint:fix` and `fmt` scripts.
