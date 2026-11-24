# Shelter v3 dev commands. v2/ is the quarry: no target builds or checks it.
.DEFAULT_GOAL := help

.PHONY: help install check lint fmt test build dev-web tailscale

# The npm workspaces that exist, from the globs in package.json. The JavaScript steps run
# once there is one, so a slice that adds a workspace puts it in the gate.
WORKSPACE_GLOBS := $(shell node -p "require('./package.json').workspaces.join(' ')")
ifneq ($(.SHELLSTATUS),0)
$(error node cannot read the workspaces in package.json; the gate needs it)
endif
JS_WORKSPACES := $(wildcard $(addsuffix /package.json,$(WORKSPACE_GLOBS)))

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

install: ## Sync the workspace and the npm workspaces; point git at the repo hooks
	uv sync --locked --all-packages
	npm ci
	git config core.hooksPath .githooks

check: lint test ## Lint, format check, type check and tests: the gate for every slice

lint: ## Lint, check formatting, type-check, and check the styling rule
	uv run --locked ruff check
	uv run --locked ruff format --check
	uv run --locked pyright
ifdef JS_WORKSPACES
	npm run -s typecheck
	node web/scripts/check-styling.mjs
else
	@echo "lint: no npm workspace yet, TypeScript skipped"
endif

fmt: ## Format and fix lint where ruff can
	uv run --locked ruff check --fix
	uv run --locked ruff format

test: ## Run every package's tests, then the web's
	uv run --locked pytest -q
ifdef JS_WORKSPACES
	npm test
else
	@echo "test: no npm workspace yet, web tests skipped"
endif

build: ## Build the shell and the plugin UIs for the hub to serve
	npm run build

dev-web: ## Run the Vite dev server (proxies /api and connection routes to the hub on :8080)
	cd web && npm run dev

tailscale: ## Serve the hub on this machine's tailnet https URL
	uv run --locked shelter service tailscale
