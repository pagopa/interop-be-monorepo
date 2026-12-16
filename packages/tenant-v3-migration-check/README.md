# Tenant V3 migration check

Job that verifies the tenant V3 migration described in ANALISI-010. It compares
the legacy tenant readmodel (`readmodel_tenant`) with the one rebuilt from the
V3 events (`readmodel_tenant_v3`) and verifies the V3 contact references
against the contact DB.

It is read-only: it never writes to any database. It is temporary and is
dismissed at the end of the recovery window.

## What it checks

At the same progress of the two projections (all readmodel reads happen in a
single `REPEATABLE READ` snapshot):

- **Rows of every tenant table** (`tenant`, `tenant_certified_attribute`,
  `tenant_certified_discrete_attribute`, `tenant_declared_attribute`,
  `tenant_verified_attribute`, `tenant_verified_attribute_verifier`,
  `tenant_verified_attribute_revoker`, `tenant_feature`, `tenant_remote_id`),
  matched by primary key: rows missing in V3, rows only in V3, changed rows
  (reporting the changed column names, never the values) and duplicated keys.
  - `tenant.contact_id` is excluded: it exists only in V3 and is verified below.
  - `tenant.onboarded_at`: the V3 epoch (`1970-01-01`) is treated as NULL, as
    the converter writes the epoch where the legacy readmodel has NULL.
- **Event stores** (`tenant.events` against `tenant_v3.events`, matched by
  `stream_id` and `version`): events missing in V3, events only in V3 and
  events whose `sequence_num`, `correlation_id` or `log_date` changed (the
  converter preserves them; type, event version and payload legitimately change
  and are not compared).
- **Final versions**: for every stream of `tenant.events`, both readmodels
  must hold the tenant at the version of the last event
  (`metadata_version`), or no tenant if the last event is a deletion
  (`TenantDeleted` or `MaintenanceTenantDeleted`; a stream recreated after a V1
  `TenantDeleted` is alive). Reported separately for `readmodel_legacy` and
  `readmodel_v3`: `missing_row`, `version_mismatch`, `unexpected_row`.
- **Event stores** (`tenant.events` against `tenant_v3.events`, matched by
  `stream_id` and `version`): events missing in V3, events only in V3 and
  events whose `sequence_num`, `correlation_id` or `log_date` changed (the
  converter preserves them; type, event version and payload legitimately change
  and are not compared).
- **Final versions**: for every stream of `tenant.events`, both readmodels
  must hold the tenant at the version of the last event
  (`metadata_version`), or no tenant if the last event is a deletion
  (`TenantDeleted` or `MaintenanceTenantDeleted`; a stream recreated after a V1
  `TenantDeleted` is alive). Reported separately for `readmodel_legacy` and
  `readmodel_v3`: `missing_row`, `version_mismatch`, `unexpected_row`.
- **No `tenant_mail` table in the V3 schema**: V3 tenants do not carry mails.
- **Contact references**: for every V3 tenant, `contact_id` must point to a
  contact whose email equals the current `CONTACT_EMAIL` of the legacy tenant
  (the one with the latest `createdAt`). Reported: `missing_contact_id`,
  `unexpected_contact_id`, `contact_not_found`, `email_mismatch`.
- **`selfcareId`** shared by more than one live V3 tenant.

Output only contains identifiers (tenant ids, attribute ids, contact ids,
`selfcareId`s), check names and column names. Emails, names and payloads are
never logged. At most 1000 differences per check are logged, plus a count.

The readmodel reads share one snapshot and so do the event store reads, but
the two databases cannot share one: run the check when the converter and the
writers are caught up with the source, otherwise recent events show up as
missing and projections as behind.

The readmodel reads share one snapshot and so do the event store reads, but
the two databases cannot share one: run the check when the converter and the
writers are caught up with the source, otherwise recent events show up as
missing and projections as behind.

The process exits with code `1` if any difference is found or if the check
fails (for example if a V3 table is missing); `0` otherwise.

## Configuration

Same variables of the other readmodel checkers (see [.env](.env)):

| Variable | Default |
| --- | --- |
| `READMODEL_SQL_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL` | local readmodel DB |
| `READMODEL_SQL_DB_SCHEMA_TENANT` | `readmodel_tenant` (legacy, source of truth) |
| `READMODEL_SQL_DB_SCHEMA_TENANT_V3` | `readmodel_tenant_v3` |
| `CONTACT_DATA_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL` | local contact DB |
| `CONTACT_DATA_DB_SCHEMA` | `contact_data` |
| `EVENTSTORE_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL` | local event store (no defaults) |
| `EVENTSTORE_DB_SCHEMA` | source events schema (`tenant`) |
| `TARGET_EVENTSTORE_DB_SCHEMA` | V3 events schema, `tenant_v3` (like the converter) |
| `EVENTSTORE_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL` | local event store (no defaults) |
| `EVENTSTORE_DB_SCHEMA` | source events schema (`tenant`) |
| `TARGET_EVENTSTORE_DB_SCHEMA` | V3 events schema, `tenant_v3` (like the converter) |
| `LOG_LEVEL` | `info` |

The contact DB user only needs `SELECT (id, email)` on `contact_data.contact`
(the `contact_reader` role of `docker/contact-data-db/local-roles.sql`). The
readmodel user needs `SELECT` on both tenant schemas.

## Run

```bash
pnpm --filter pagopa-interop-tenant-v3-migration-check start
```

## Tests

```bash
# pure logic and mocked queries, no Docker needed
pnpm --filter pagopa-interop-tenant-v3-migration-check test:unit
# real Postgres containers (readmodel and contact DB), Docker required
pnpm --filter pagopa-interop-tenant-v3-migration-check test:integration
```

## Adding the new tenant tables later

The V3 tables do not exist yet, so for now the check stops immediately with
`Tables missing in schema readmodel_tenant_v3: ...`. When they are available:

1. **Create the V3 schema** in the readmodel DB (`read_model.<env>_tenant_v3`
   in the environments): the same tables as `readmodel_tenant`
   ([docker/readmodel-db/tenant.sql](../../docker/readmodel-db/tenant.sql))
   **except `tenant_mail`**, plus `flyway_schema_history`, with the same
   columns, primary keys and foreign keys. The user of the replay writer
   (`tenant_v3_rmw_user`) needs INSERT/UPDATE/DELETE/SELECT on all tables but
   `flyway_schema_history`; the user running this check needs `SELECT`.
2. **Locally**, add a file to `docker/readmodel-db/` (for example
   `tenant-v3.sql`) with the DDL of point 1, and reset the local
   infrastructure (`scripts/infra-reset.sh`), as the init scripts only run on a
   fresh volume. Keep the same file name pattern as the other scripts there,
   so that the testcontainers started by the integration tests pick it up too.
3. **Integration tests**: `createV3Schema` in [test/utils.ts](test/utils.ts)
   currently builds the V3 schema from `tenant.sql` with the schema renamed and
   `tenant_mail` dropped. Once the real DDL exists (point 2), make it read that
   file instead, so the tests run against the real V3 structure.
4. **If the schema name differs** from `readmodel_tenant_v3` set
   `READMODEL_SQL_DB_SCHEMA_TENANT_V3` in the job environment.
5. **If a V3 table is added or renamed**, update `tenantTableChecks` in
   [readModelCheckService.ts](src/services/readModelCheckService.ts) (name,
   primary key columns, ignored columns): `requiredV3Tables` follows
   automatically.
6. The V3 event store table (`tenant_v3.events`, DDL in
   [tenant_v3_events.sql](../tenant-events-v3-converter/sql/tenant_v3_events.sql))
   must exist too: the check fails with `Event tables missing` otherwise.
7. Run the replay writer (`tenant-readmodel-writer-sql` with
   `READMODEL_SQL_DB_SCHEMA_TENANT=readmodel_tenant_v3`) and then this check.

## Loading the V3 events dump locally

To get the V3 events in the local event store (`tenant_v3.events`), put the
`pg_dump` of the events in the repository root as `tenant-v3-events-dump.sql`
(it is git-ignored) and, with the local docker compose containers running:

```bash
scripts/import-tenant-v3-events-dump.sh            # or: ... path/to/dump.sql
```

The script reads only the `COPY ... events ... FROM stdin;` block of the dump
(the rest of the `pg_dump` is ignored), creates `tenant_v3.events` if missing,
**truncates it** and loads the dump, all in one transaction. It checks that the
number of rows loaded matches the dump. Set `EVENT_STORE_CONTAINER` to use
`docker exec` on a specific container instead of `docker compose exec`.
