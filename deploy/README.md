# Production deployment

PENGU deploys as a Docker Compose stack: Caddy, player web, admin web, Go API,
night worker, one-shot migrations, and PostgreSQL.

## 1. Prepare DNS and the host

- Point `DOMAIN` and `ADMIN_DOMAIN` at the host. Keep the admin console on a
  separate hostname.
- Install Docker Engine with the Compose plugin.
- Allow inbound TCP 80/443 only. PostgreSQL and application ports stay on the
  private Compose network.
- Put the host behind Cloudflare if used, with end-to-end TLS to Caddy.

## 2. Create production configuration

Copy `.env.example` to `.env` on the host. At minimum, replace:

- `POSTGRES_PASSWORD` with a random password.
- `SESSION_SECRET` and `ADMIN_SESSION_SECRET` with different random values of
  at least 32 bytes.
- `DOMAIN`, `ADMIN_DOMAIN`, `ADMIN_WEBAUTHN_RP_ID`, and
  `ADMIN_WEBAUTHN_ORIGINS` with the real HTTPS hostnames.
- Bootstrap admin variables only during first-passkey enrollment; remove the
  bootstrap token immediately afterward.

Keep `FAKE_MONEY_MODE=true` until BSC testnet verification has passed end to
end. Never put the treasury signing key on this host.

Validate configuration without printing resolved secrets:

```sh
docker compose -f deploy/docker-compose.yml config --quiet
```

## 3. Deploy

```sh
docker compose -f deploy/docker-compose.yml pull caddy postgres migrate
docker compose -f deploy/docker-compose.yml up -d --build --wait --wait-timeout 180
docker compose -f deploy/docker-compose.yml ps
```

The `migrate` service must exit with code 0 before API and worker startup. Never
manually edit the database schema.

## 4. Verify

```sh
curl --fail --silent --show-error https://$DOMAIN/healthz
curl --fail --silent --show-error https://$DOMAIN/api/v1/admission/status
curl --fail --silent --show-error https://$DOMAIN/
curl --fail --silent --show-error https://$ADMIN_DOMAIN/
docker compose -f deploy/docker-compose.yml logs --tail=100 api worker migrate
```

Confirm the migration state is clean:

```sh
docker compose -f deploy/docker-compose.yml exec -T postgres \
  psql -U pengu -d pengu -tAc "SELECT version, dirty FROM schema_migrations"
```

## 5. Backup and rollback

Configure `BACKUP_GPG_RECIPIENT` and an offsite `BACKUP_DEST`, then schedule
`scripts/backup.sh`. Test restores regularly with `scripts/restore-test.sh`.

Application rollback is an image/source rollback followed by:

```sh
docker compose -f deploy/docker-compose.yml up -d --build --wait
```

Do not migrate down automatically after production data exists. The v1.2 down
migration preserves old `FATIGUE` replay rows with a `NOT VALID` compatibility
constraint, but schema rollback still requires an explicit operator decision.
