.PHONY: dev dev-web dev-api dev-worker migrate-up migrate-down db-up db-down test-api build backup graph

# --- local dev ---
db-up:
	docker run -d --name pengu-pg -e POSTGRES_USER=pengu -e POSTGRES_PASSWORD=change-me-in-prod -e POSTGRES_DB=pengu -p 5432:5432 postgres:16-alpine || docker start pengu-pg

db-down:
	docker stop pengu-pg || true

migrate-up:
	docker run --rm -v $(CURDIR)/migrations:/migrations migrate/migrate -path=/migrations -database "postgres://pengu:change-me-in-prod@host.docker.internal:5432/pengu?sslmode=disable" up

migrate-down:
	docker run --rm -v $(CURDIR)/migrations:/migrations migrate/migrate -path=/migrations -database "postgres://pengu:change-me-in-prod@host.docker.internal:5432/pengu?sslmode=disable" down 1

dev-web:
	npm run dev --workspace apps/web

dev-api:
	go run ./apps/api/cmd/api

dev-worker:
	go run ./apps/api/cmd/worker

test-api:
	cd apps/api && go test ./...

# --- full stack (production-like) ---
stack-up:
	docker compose -f deploy/docker-compose.yml up -d --build

stack-down:
	docker compose -f deploy/docker-compose.yml down

# --- backups (see scripts/backup.sh; destination must be offsite) ---
backup:
	bash scripts/backup.sh

# --- knowledge graph for AI agents (graphify; AST-only, no API cost) ---
# pip install "graphifyy[sql]"   # [sql] also indexes migrations/*.sql
graph:
	graphify update .
