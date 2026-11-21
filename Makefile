# Shelter v2 dev commands.
.DEFAULT_GOAL := help

.PHONY: help install check lint fmt test ui-e2e ui-baseline typegen typegen-check build dev-web deploy tailscale tv

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

install: ## Sync the workspace and the npm workspaces; point git at the repo hooks
	uv sync --locked --all-packages
	npm ci
	cd web && npx playwright install chromium
	git config core.hooksPath .githooks

check: lint test ui-e2e ## Lint, format check, type check, tests and screens: the gate for every slice

lint: typegen-check ## Lint, check formatting, type-check, and check the generated TypeScript types and the styling rule
	uv run --locked ruff check
	uv run --locked ruff format --check
	uv run --locked pyright
	npm run -s typecheck
	node web/scripts/check-styling.mjs
	node web/scripts/check-tv-css.mjs web/sdk/src/theme.css

fmt: ## Format and fix lint where ruff can
	uv run --locked ruff check --fix
	uv run --locked ruff format

test: ## Run every package's tests, then the web's
	uv run --locked pytest -q
	npm test

ui-e2e: ## Build the shell and the plugin UIs, then check every screen with Playwright
	npm run -s build
	cd web && npx playwright test

ui-baseline: ## Build, then rewrite the local Playwright screenshots
	npm run -s build
	cd web && npx playwright test --update-snapshots=all

typegen: ## Generate the TypeScript types of the web and the TV app from the hub's wire models
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs

typegen-check: ## Fail if the generated TypeScript types are out of date
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs --check

build: ## Build the shell, the plugin UIs and the TV app for the hub to serve
	npm run build

dev-web: ## Run the Vite dev server (proxies /api to the hub on :8080)
	cd web && npm run dev

deploy: build ## Build the shell and (re)start the hub as a systemd user service
	uv sync --locked --all-packages
	uv run --locked shelter service install

tailscale: ## Serve the hub on this machine's tailnet https URL
	uv run --locked shelter service tailscale

# This PC's LAN address as the TV sees it. Override: make tv HUB_URL=http://10.0.0.5:8080
LAN_IP = $(shell ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
HUB_URL ?= http://$(LAN_IP):8080
TV_DEVICE ?= lgtv

# The TV loads the shell the hub serves, so `tv` builds it first.
tv: build ## Build the shell, package the webOS launcher for HUB_URL, install it on the TV and launch it
	webos/scripts/package.sh $(HUB_URL)
	ares-install --device $(TV_DEVICE) webos/build/*.ipk
	ares-launch --device $(TV_DEVICE) org.shelter.tv
