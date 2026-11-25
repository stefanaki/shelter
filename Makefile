# Shelter v3 dev commands. v2/ is the quarry: no target builds or checks it.
.DEFAULT_GOAL := help

.PHONY: help install check lint fmt test ui-e2e ui-baseline typegen typegen-check build dev-web deploy tailscale tv tv-install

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
	cd web && npx playwright install chromium
	git config core.hooksPath .githooks

check: lint test ui-e2e ## Lint, format check, type check, tests and screens: the gate for every slice

lint: ## Lint, check formatting, type-check, and check the generated types and the styling rule
	uv run --locked ruff check
	uv run --locked ruff format --check
	uv run --locked pyright
ifdef JS_WORKSPACES
	npm run -s typecheck
	$(MAKE) -s typegen-check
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

ui-e2e: ## Build the shell, then check every screen with Playwright against the fake hub
	npm run -s build
	cd web && npx playwright test

ui-baseline: ## Build, then rewrite the local Playwright screenshots
	npm run -s build
	cd web && npx playwright test --update-snapshots=all

typegen: ## Generate the TypeScript types and the forms corpus from the kernel's models
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs

typegen-check: ## Fail if a generated type or the forms corpus is out of date
	uv run --locked -q shelter typegen | node web/scripts/typegen.mjs --check

build: ## Build the shell, the plugin UIs and the TV app for the hub to serve
	npm run build

dev-web: ## Run the Vite dev server (proxies /api and connection routes to the hub on :8080)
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

# The TV loads its app from the hub at /tv/, so `tv` builds it beside the launcher.
tv: ## Build the TV app and package the webOS launcher for HUB_URL
	npm run -w webos/app build
	webos/scripts/package.sh $(HUB_URL)

tv-install: tv ## Install the packaged launcher on the TV (TV_DEVICE) and launch it
	ares-install --device $(TV_DEVICE) webos/build/*.ipk
	ares-launch --device $(TV_DEVICE) org.shelter.tv
