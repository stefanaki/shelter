# Shelter v3 dev commands.
.DEFAULT_GOAL := help

.PHONY: help install check fmt typegen build ui-baseline deploy tv tv-install

# The TV reaches the hub at this PC's LAN address. Override: make tv HUB_URL=http://10.0.0.5:8080
HUB_URL ?= http://$(shell ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'):8080
TV_DEVICE ?= lgtv

help: ## Show this help
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

install: ## Sync the Python and npm workspaces, install Chromium, point git at the repo hooks
	uv sync --locked --all-packages
	npm ci
	cd apps/web && npx playwright install chromium
	git config core.hooksPath .githooks

check: ## The gate: lint, format, types, generated files, styling, layers, tests, then the screens
	uv run --locked ruff check
	uv run --locked ruff format --check
	npx prettier --check .
	uv run --locked pyright
	npm run -s typecheck
	uv run --locked -q shelter typegen | node apps/web/scripts/typegen.mjs --check
	node apps/web/scripts/check-styling.mjs
	uv run --locked python scripts/check_layers.py
	uv run --locked pytest -q
	npm test
	npm run -s build
	cd apps/web && npx playwright test

fmt: ## Format, and fix lint where ruff can
	uv run --locked ruff check --fix
	uv run --locked ruff format
	npx prettier --write .

typegen: ## Write the TypeScript types and the forms corpus from the kernel's models
	uv run --locked -q shelter typegen | node apps/web/scripts/typegen.mjs

build: ## Build the shell, the plugin UIs and the TV app for the hub to serve
	npm run build

ui-baseline: ## Build, then rewrite the local Playwright screenshots
	npm run -s build
	cd apps/web && npx playwright test --update-snapshots=all

deploy: build ## (Re)start the hub as a systemd user service
	uv sync --locked --all-packages
	uv run --locked shelter service install

# The TV loads its app from the hub at /tv/, so `tv` builds it beside the launcher.
tv: ## Build the TV app and package the webOS launcher for HUB_URL
	npm run -w apps/tv/app build
	apps/tv/scripts/package.sh $(HUB_URL)

tv-install: tv ## Install the packaged launcher on the TV (TV_DEVICE) and launch it
	ares-install --device $(TV_DEVICE) apps/tv/build/*.ipk
	ares-launch --device $(TV_DEVICE) org.shelter.tv
