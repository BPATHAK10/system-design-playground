# Everyday commands for running the site with Docker: `make` lists them.
# Production (compose.yaml) unless ENV=dev, which means compose.dev.yaml.
.DEFAULT_GOAL := help
.PHONY: help setup deploy up down restart status logs users backup backups \
	restore build update check prune ship send-content dev shell

ENV ?= prod
ifeq ($(ENV),dev)
COMPOSE ?= docker compose -f compose.dev.yaml
else
COMPOSE ?= docker compose
endif
export COMPOSE

SERVICE ?=
FILE ?=
# For ship and send-content: the server, and the repository's folder there.
HOST ?=
DIR ?= system-design-playground
PLATFORM ?= linux/amd64
OPS := sh deploy/ops.sh
# Images from this repository carry this label, so pruning leaves others be.
OLD_IMAGES := docker image prune -f --filter label=project=system-design

help: ## Show these commands
	@awk 'BEGIN { FS = ":.*## " } \
		/^##@/ { printf "\n%s\n", substr($$0, 5) } \
		/^[a-z-]+:.*## / { printf "  make %-13s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@echo

##@ Run the site
setup: ## Make .env from .env.example (then fill it in)
	@$(OPS) setup

deploy: ## Build and start or update the site, wait until it's healthy
	@$(OPS) check-env
	$(COMPOSE) up -d --build --remove-orphans --wait --wait-timeout 120
	@$(OLD_IMAGES) >/dev/null
	@$(OPS) status

up: ## Start the site as last built (or as sent by make ship)
	@$(OPS) check-env
	$(COMPOSE) up -d --no-build --remove-orphans --wait --wait-timeout 120

down: ## Stop the site; everyone's data is kept
	$(COMPOSE) down

restart: ## Restart the site, or one part: make restart SERVICE=api
	$(COMPOSE) restart $(SERVICE)

status: ## Containers, health, memory, image sizes, data and backups
	@$(OPS) status

logs: ## Follow the logs, or one part's: make logs SERVICE=api
	$(COMPOSE) logs -f --tail 100 $(SERVICE)

users: ## List the accounts, with when each was made
	@$(OPS) users

##@ Data
backup: ## Save everyone's data in backups/ (ENV=dev: the dev server's)
	@$(OPS) backup

backups: ## List the backups, newest first
	@$(OPS) backups

restore: ## Put a backup back: make restore FILE=backups/<name>.sqlite.gz
	@$(OPS) restore "$(FILE)"

##@ Build and update
build: ## Build the images without starting them
	$(COMPOSE) build

update: ## Newer base images and tunnel, rebuilt and restarted
	$(COMPOSE) pull --ignore-buildable
	$(COMPOSE) build --pull
	@$(MAKE) --no-print-directory deploy

check: ## Types, formatting and tests, in a container
	docker build --target build -t system-design-build .
	docker run --rm system-design-build npm run check

prune: ## Remove this site's old images, and Docker's build cache
	$(OLD_IMAGES)
	docker image rm system-design-build 2>/dev/null || true
	docker builder prune -f

ship: ## Build here, run on a small server: make ship HOST=me@server
	@test -n "$(HOST)" || { echo 'Say where: make ship HOST=me@server'; exit 1; }
	docker buildx build --platform $(PLATFORM) --target web -t system-design-web --load .
	docker buildx build --platform $(PLATFORM) --target api -t system-design-api --load .
	docker save system-design-web system-design-api | gzip | ssh $(HOST) 'gunzip | docker load'
	ssh $(HOST) 'cd $(DIR) && make up && docker image prune -f --filter label=project=system-design'

send-content: ## Copy your personal readings to the server: HOST=me@server
	@test -n "$(HOST)" || { echo 'Say where: make send-content HOST=me@server'; exit 1; }
	rsync -az --delete --exclude drafts/ public/private-content/ \
		$(HOST):$(DIR)/public/private-content/

##@ Development
dev: ## The dev server with hot reload: http://localhost:5173/app/
	docker compose -f compose.dev.yaml up

shell: ## A shell in a running part: make shell SERVICE=api
	$(COMPOSE) exec $(or $(SERVICE),api) sh
