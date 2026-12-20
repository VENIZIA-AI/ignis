# Where the lint and format configs sit. Every lint and format call of the Makefiles goes through these two
# variables: a bare `bun lint` or `bun fmt` reads neither file and quietly uses Bun's own defaults.
#   LINT_CONFIG_FILE  per project, relative to the project folder (a project's own rules and paths)
#   FMT_CONFIG_FILE   one file at the repository root, shared by every project
LINT_CONFIG_FILE := .configs/linters/lint.toml
FMT_CONFIG_FILE := .configs/formatters/fmt.toml
