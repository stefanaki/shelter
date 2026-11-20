# Shelter v2 dev commands.
.DEFAULT_GOAL := help

.PHONY: help install check lint fmt test typegen typegen-check build dev-web

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

install: ## Sync the workspace and the npm workspaces; point git at the repo hooks
	uv sync --locked --all-packages
	npm ci
	git config core.hooksPath .githooks

check: lint test ## Lint, format check, type check and tests: the gate for every slice

lint: typegen-check ## Lint, check formatting, type-check, and check the generated web types
	uv run --locked ruff check
	uv run --locked ruff format --check
	uv run --locked pyright
	npm run -s typecheck

fmt: ## Format and fix lint where ruff can
	uv run --locked ruff check --fix
	uv run --locked ruff format

test: ## Run every package's tests, then the web's
	uv run --locked pytest -q
	npm test

typegen: ## Generate the web's TypeScript types from the hub's wire models
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs

typegen-check: ## Fail if the generated web types are out of date
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs --check

build: ## Build the shell for the hub to serve
	npm run build

dev-web: ## Run the Vite dev server (proxies /api to the hub on :8080)
	cd web && npm run dev
