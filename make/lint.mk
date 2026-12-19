# Lint and format the packages, the wiki scripts and scripts/.

# Each project lints itself, from its own .configs/ and with its own tools (its node_modules/.bin).
# `bun lint` and `bun fmt` read the files named in make/lint-names.mk: a project's .configs/linters/lint.toml and the
# repository's .configs/formatters/fmt.toml. Paths are ignored through .gitignore and the files' `ignorePatterns`.
include make/lint-names.mk
FMT_GLOB := "**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"
BUN_LINT := bun --config=$(LINT_CONFIG_FILE) lint --no-script
BUN_FMT := bun --config=$(CURDIR)/$(FMT_CONFIG_FILE) fmt --no-script
# $(1) project dir; $(2) what bun lint checks (default .); $(3) what bun fmt checks.
LINT_PROJECT = cd $(1) && $(BUN_LINT) --max-warnings=0 $(or $(2),.) && $(BUN_FMT) --check $(or $(3),$(FMT_GLOB))

LINT_PKG_TARGETS := $(addprefix lint-,$(PACKAGES))
LINT_FIX_PKG_TARGETS := $(addprefix lint-fix-,$(PACKAGES))

.PHONY: lint lint-all lint-fix lint-packages lint-wiki lint-scripts lint-files lint-fix-packages fmt-files fmt-scripts fmt-wiki changelog-check \
        $(LINT_PKG_TARGETS) $(LINT_FIX_PKG_TARGETS)

lint: lint-packages
	@echo "✅ Linting completed."

lint-all: lint-packages lint-scripts lint-files lint-wiki changelog-check
	@echo "✅ All linting completed."

lint-packages: $(LINT_PKG_TARGETS)

# Everything lint-all checks: the packages, the files no package reaches, scripts/ and the wiki.
lint-fix: lint-fix-packages fmt-files fmt-scripts fmt-wiki

lint-fix-packages: $(LINT_FIX_PKG_TARGETS)

# Static pattern rules: make skips implicit-rule search for .PHONY targets, so a plain `lint-%`
# would never match. The release workflow calls `make lint-<package dir>`.
$(LINT_PKG_TARGETS): lint-%:
	@echo "🔍 Linting packages/$*..."
	@$(MAKE) --no-print-directory -C packages/$* lint

$(LINT_FIX_PKG_TARGETS): lint-fix-%:
	@$(MAKE) --no-print-directory -C packages/$* lint-fix

# Gate: a Breaking Change entry from `knowledge.migrationFrom` on carries a valid `migration:` block. Runs the installed VULCAN, no build.
changelog-check:
	@$(VULCAN) check changelog

# site/ is the VitePress theme, written to its API (a `Layout` render method), so only the wiki's
# own scripts are linted; the formatter also covers its CSS, Vue and JSON. The sidebar config (.vitepress/config.mts) keeps its one-entry-per-line
# layout, so formatting skips it.
# A variable, not inline: the comma in {ts,js} would split the $(call) arguments.
WIKI_FMT_GLOB := "**/*.{ts,js,json,css,html,vue}" "scripts/*.mts"
lint-wiki:
	@echo "🔍 Linting docs/wiki..."
	@$(call LINT_PROJECT,docs/wiki,scripts,$(WIKI_FMT_GLOB))

# The wiki's fixer: the same tools as lint-wiki, with --fix and write mode.
fmt-wiki:
	@cd docs/wiki && $(BUN_LINT) --fix --rule=arrow-body-style:off scripts && $(BUN_FMT) $(WIKI_FMT_GLOB)

# Files no project target reaches: the root package.json, the workflows, .agents, .configs, the preset
# templates and the examples
# (formatting only; an example keeps its own lint, typecheck and test scripts). drizzle-kit rewrites the
# migration snapshots, and openapi-typescript writes rpc-client-app's schema.d.ts, on their own.
FILES_GLOB := package.json "{.github,.agents,.configs,presets,examples}/**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"
FILES_IGNORE := --ignore-pattern "examples/*/migration/meta/**" --ignore-pattern "examples/rpc-client-app/src/api/schema.d.ts"

lint-files:
	@echo "🔍 Linting package.json, .github, .agents, .configs, presets and examples..."
	@$(BUN_FMT) --check $(FILES_GLOB) $(FILES_IGNORE)

fmt-files:
	@$(BUN_FMT) $(FILES_GLOB) $(FILES_IGNORE)

# `scripts/` is not a workspace member: it formats with the same fmt.toml.
SCRIPTS_FMT_GLOB := "scripts/**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"
lint-scripts:
	@echo "🔍 Linting scripts/..."
	@$(BUN_FMT) --check $(SCRIPTS_FMT_GLOB)
	@bun check --no-pretty -p scripts/tsconfig.json

fmt-scripts:
	@$(BUN_FMT) $(SCRIPTS_FMT_GLOB)
