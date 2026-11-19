# Shelter v2 dev commands.
.DEFAULT_GOAL := help

.PHONY: help install check lint fmt test

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-8s %s\n", $$1, $$2}'

install: ## Sync the workspace and point git at the repo hooks
	uv sync --locked --all-packages
	git config core.hooksPath .githooks

check: lint test ## Lint, format check, type check and tests: the gate for every slice

lint: ## Lint, check formatting and type-check
	uv run --locked ruff check
	uv run --locked ruff format --check
	uv run --locked pyright

fmt: ## Format and fix lint where ruff can
	uv run --locked ruff check --fix
	uv run --locked ruff format

test: ## Run every package's tests
	uv run --locked pytest -q
