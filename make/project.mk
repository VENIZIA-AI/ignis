# The shared build and lint targets of one package. A package Makefile sets the variables below
# and includes this file.
#
#   FORMATS      esm (default) | plain - which output `build` emits: ES modules in dist/esm, or tsc's own
#                outDir from tsconfig.json
#   ESM_TSCONFIG the program the ESM pass emits (default .configs/builders/tsconfig.build.json)
#   POST_BUILD   a shell step only this package has, run after the emit
#
# Every tool comes from the package's node_modules/.bin, by absolute path: a recipe never depends on
# PATH (`sh ./scripts/build.sh` once died at a missing tool with CJS emitted and ESM stale).
# The one exception is bun itself, which runs every recipe. Type checking is `bun check` (same
# diagnostics as `tsc --noEmit`, a fraction of the time); tsc still emits the JS and the .d.ts.

BIN := $(CURDIR)/node_modules/.bin
# `--inlineSources` fills `sourcesContent` in every .js.map, so a bundler never looks for a `src/` the
# tarball lacks. Declaration maps stay as tsc writes them: atlas and editors map a .d.ts back to its
# source line through them, and no bundler loads them.
TSC := $(BIN)/tsc --inlineSources
TYPECHECK := bun check --no-pretty
ROOT := $(abspath $(dir $(lastword $(MAKEFILE_LIST)))/..)

FORMATS ?= esm
ESM_TSCONFIG ?= .configs/builders/tsconfig.build.json

# The program `build` emits, type-checked before `rebuild` deletes dist: one that fails after clean
# leaves an empty dist, which looks like a hundred unrelated import failures downstream.
EMIT_TSCONFIGS := $(if $(filter esm,$(FORMATS)),$(ESM_TSCONFIG))

# The code and every JSON, YAML, CSS, HTML and Vue file (package.json keys are sorted); not Markdown.
FMT_GLOB := "**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"
# bun fmt reads [fmt] from the root bunfig.toml; --no-script keeps a package.json "fmt" script from taking over.
BUN_FMT_FLAGS := --no-script

# Paths this package must not lint or format, relative to the package - generated files, bundles:
#   LINT_IGNORE := src/generated.ts dev-dist/** public/**
# Set it in the package Makefile before the include. `ignorePatterns` inside .configs/ cannot do this:
# they resolve against .configs/ and match nothing.
LINT_IGNORE ?=
LINT_IGNORE_FLAGS = $(foreach glob,$(LINT_IGNORE),--ignore-pattern "$(glob)")

.PHONY: build typecheck clean rebuild lint lint-fix

# tsconfig.json covers the tests too, so a broken test fails here, before anything is emitted.
typecheck:
	@$(TYPECHECK) -p tsconfig.json
	@for config in $(filter-out tsconfig.json,$(EMIT_TSCONFIGS)); do $(TYPECHECK) -p $$config || exit 1; done

# Sources import each other as `#src/...` (package.json `imports`) and with their `.ts` extension;
# `rewriteRelativeImportExtensions` makes tsc emit `.js`, and esm-marker writes the `imports` that
# resolve `#src/...` inside dist/esm. No post-emit rewrite step.
build:
	@echo "START | Building $(notdir $(CURDIR))..."
	@$(TYPECHECK) -p tsconfig.json
ifneq ($(filter plain,$(FORMATS)),)
	@$(TSC) -p tsconfig.json --extendedDiagnostics
endif
ifneq ($(filter esm,$(FORMATS)),)
	@echo ">>> Building ESM..."
	@$(TSC) -p $(ESM_TSCONFIG) --extendedDiagnostics
	@bun $(ROOT)/scripts/build/esm-marker.ts
endif
	$(if $(POST_BUILD),@$(POST_BUILD))
	@echo "DONE | Build completed successfully!"

# A stale .tsbuildinfo next to a .configs/ tsconfig makes tsc think it is up to date and emit
# nothing - a "DONE" build with an empty dist.
clean:
	@rm -rf dist *.tsbuildinfo .configs/builders/*.tsbuildinfo

# Type-check before cleaning: a failure after clean leaves an empty dist, which looks like a hundred
# unrelated import failures downstream.
rebuild: typecheck clean
	@$(MAKE) --no-print-directory build TYPECHECK=true

lint:
	@$(BIN)/oxlint -c .configs/lints/oxlint.config.mts --deny-warnings $(LINT_IGNORE_FLAGS) .
	@$(BIN)/eslint -c .configs/lints/eslint.config.mjs --max-warnings 0 $(LINT_IGNORE_FLAGS) .
	@bun fmt $(BUN_FMT_FLAGS) --check $(FMT_GLOB) $(LINT_IGNORE_FLAGS)

lint-fix:
	@$(BIN)/oxlint -c .configs/lints/oxlint.config.mts --fix $(LINT_IGNORE_FLAGS) .
	@$(BIN)/eslint -c .configs/lints/eslint.config.mjs --fix $(LINT_IGNORE_FLAGS) .
	@bun fmt $(BUN_FMT_FLAGS) $(FMT_GLOB) $(LINT_IGNORE_FLAGS)
