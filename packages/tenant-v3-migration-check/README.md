# Tenant V3 migration check

Temporary, read-only job that verifies the migration of the tenant history to
the V3 events (see ANALISI-010). It never writes to any database.

The migration has three moving parts:

1. `tenant-events-v3-converter` reads the source events (`tenant.events`,
   event versions 1 and 2) and writes the V3 events (`tenant_v3.events`). The
   address of every tenant contact is moved to the contact DB and the V3 tenant
   references it with a `contactId`.
2. `tenant-readmodel-writer-sql` projects the source events into the legacy
   readmodel (`readmodel_tenant`).
3. A second instance of the same writer projects the V3 events into a separate
   schema (`readmodel_tenant_v3`).

This job compares the two projections and the two event stores, and verifies
the contact references against the contact DB. If the migration is correct,
the V3 readmodel is the legacy one, plus the contacts.

## What it checks

### Readmodel tables

Every tenant table of `readmodel_tenant` is compared with its V3 counterpart,
row by row, using the primary key: `tenant`, `tenant_certified_attribute`,
`tenant_certified_discrete_attribute`, `tenant_declared_attribute`,
`tenant_verified_attribute`, `tenant_verified_attribute_verifier`,
`tenant_verified_attribute_revoker`, `tenant_feature`, `tenant_remote_id`.

For each table it reports rows missing in V3, rows only in V3, rows whose
columns differ (only the column names are reported) and primary keys that
appear more than once.

Two intentional differences are not reported:

- `tenant.contact_id` exists only in V3 and is verified separately (below).
- `tenant.onboarded_at`: for tenants without an onboarding date the converter
  writes the Unix epoch, while the legacy readmodel has `NULL`. The epoch is
  treated as `NULL`.

`tenant_mail` is not compared: V3 tenants carry no mails.

### Event stores

`tenant.events` and `tenant_v3.events` are matched by `(stream_id, version)`.
The converter preserves `sequence_num`, `correlation_id` and `log_date`, so
events missing in V3, events only in V3 and events with a different value in
one of those columns are reported. Type, event version and payload change on
purpose and are not compared.

### Final versions

For every stream of the source event store, both readmodels must hold the
tenant at the version of the stream's last event (`metadata_version`), or no
tenant if the last event deletes it (`TenantDeleted` or
`MaintenanceTenantDeleted`). This is reported for each projection separately:
a missing row, a tenant at a different version, or a tenant that should not
exist.

### Contacts

For every V3 tenant that exists in the legacy readmodel, the `contact_id` must
point to a contact in the contact DB whose address is the tenant's current
contact in the legacy readmodel: the `CONTACT_EMAIL` mail with the latest
`createdAt`. If two different addresses share the latest `createdAt` either is
accepted (the converter blocks the stream on a real tie).

**Limitations.** Only the *current* contact references are verified. A contact
that a historical event still needs but is missing, and orphaned contacts left
by a failed conversion, are not detected: verify them separately before the
cutover.

### `SelfcareMappingDeleted` (V1)

The legacy writer consumes it without changing the row, while the V3 writer
upserts the tenant and records the event version. For streams ending with such
events the legacy projection is expected at the last version that is not a
`SelfcareMappingDeleted`, and `metadata_version` differences of those tenants
are ignored.

### Event content

Only metadata is compared: payloads and event types of the V3 events are not
validated here. Check the converter's own tests and its anomaly report for
that.

### `tenant_mail` in the V3 schema (optional)

When `CHECK_TENANT_MAIL_IN_V3_SCHEMA=true`, it reports a `tenant_mail` table
in the V3 schema. It is off by default: the V3 schema must not contain
`tenant_mail`, so in the release runbook either enable it or verify the
table's absence manually.

## When to run it

**Run it before the copy-back** of the V3 events into the source event store.
After the copy-back the source V1 events are rewritten as V3 and the legacy
mails are gone, so the comparisons (events, contacts, legacy readmodel) would
report many false differences. The source and V3 schemas must be different:
the job refuses to start otherwise.

The readmodel reads happen in one `REPEATABLE READ` snapshot, and so do the
event store reads. The two databases cannot share a snapshot, so run the job
when the converter and both writers are caught up with the source (consumer
lag 0 on `event-store.tenant.events` for the converter and the legacy writer,
and on `event-store.tenant_v3.events` for the V3 writer). Otherwise recent
events show up as missing and the projections as behind. Most of the
differences of a run on lagging projections are `final_version:*`,
`tenant:changed` (versions and update dates) and child-table `changed` rows
that only differ in `metadata_version`.

## Running it

```bash
pnpm --filter pagopa-interop-tenant-v3-migration-check start
```

The job logs every difference and exits with code `1` if there is any, or if
the check itself fails (for example a missing table). It exits with `0`
otherwise.

### Configuration

Same variables as the other readmodel checkers; see [.env](.env) for the local
values.

| Variable                                                                             | Description                                                   | Default                                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------- |
| `READMODEL_SQL_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL` | Readmodel DB                                                  |                                           |
| `READMODEL_SQL_DB_SCHEMA_TENANT`                                                     | Legacy tenant schema (the reference)                          | `readmodel_tenant`                        |
| `READMODEL_SQL_DB_SCHEMA_TENANT_V3`                                                  | V3 tenant schema                                              | `readmodel_tenant_v3`                     |
| `CONTACT_DATA_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL`  | Contact DB                                                    |                                           |
| `CONTACT_DATA_DB_SCHEMA`                                                             | Contact schema                                                | `contact_data`                            |
| `EVENTSTORE_DB_HOST` / `_PORT` / `_NAME` / `_USERNAME` / `_PASSWORD` / `_USE_SSL`    | Event store DB                                                |                                           |
| `EVENTSTORE_DB_SCHEMA`                                                               | Schema of the source events                                   | `tenant`                                  |
| `TARGET_EVENTSTORE_DB_SCHEMA`                                                        | Schema of the V3 events (same name the converter uses)        | `tenant_v3`                               |
| `CHECK_TENANT_MAIL_IN_V3_SCHEMA`                                                     | `true` reports a `tenant_mail` table in the V3 schema         | `false`                                   |
| `LOG_LEVEL`                                                                          | Log level                                                     | `info`                                    |

Database permissions:

- the readmodel user needs `SELECT` on both tenant schemas;
- the event store user needs `SELECT` on both events tables;
- the contact DB user only needs `SELECT (id, email)` on `contact_data.contact`
  (the `contact_reader` role of
  [local-roles.sql](../../docker/contact-data-db/local-roles.sql)).

## Reading the output

Each check logs a line `[<check>] N difference(s)` followed by one line per
difference, with the key of the row and, for changed rows, the names of the
differing columns. At most 1000 lines are logged per check, followed by the
number of those not shown. Emails, names and payloads are never logged, only
identifiers (tenant, attribute, contact ids), check names and column names.

| Check                                                                                | Meaning                                                                                   |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `<table>:missing_in_v3`                                                              | Row in the legacy readmodel with no counterpart in V3                                     |
| `<table>:unexpected_in_v3`                                                           | Row in V3 with no counterpart in the legacy readmodel                                     |
| `<table>:changed`                                                                    | Same key, different columns (listed)                                                      |
| `<table>:duplicated_key_legacy` / `<table>:duplicated_key_v3`                        | Primary key that appears more than once                                                   |
| `events:missing_in_v3` / `events:unexpected_in_v3` / `events:changed`                | Difference between the two event stores                                                   |
| `final_version:<readmodel_legacy\|readmodel_v3>:missing_row`                         | The projection has no tenant for a stream that should have one                            |
| `final_version:<readmodel_legacy\|readmodel_v3>:version_mismatch`                    | Tenant not at the last version of its stream (`expected=` and `found=` are in the key)    |
| `final_version:<readmodel_legacy\|readmodel_v3>:unexpected_row`                      | Tenant that exists although its stream ends with a deletion, or has no stream             |
| `contact:missing_contact_id`                                                         | The legacy tenant has a contact, the V3 one has no `contact_id`                           |
| `contact:unexpected_contact_id`                                                      | The V3 tenant has a `contact_id`, the legacy one has no contact                           |
| `contact:contact_not_found`                                                          | The `contact_id` does not exist in the contact DB                                         |
| `contact:email_mismatch`                                                             | The contact holds an address other than the current one                                   |
| `schema:tenant_mail_exists_in_v3`                                                    | `tenant_mail` exists in the V3 schema (only with `CHECK_TENANT_MAIL_IN_V3_SCHEMA=true`)   |

The same tenant usually shows up in several checks. For example, a tenant that
the V3 projection has not caught up with has a `tenant:changed`, a
`final_version:readmodel_v3:version_mismatch` and possibly a
`contact:missing_contact_id`. Fix the projection lag first, then re-run.

## Tests

```bash
# pure logic and mocked queries, no Docker needed
pnpm --filter pagopa-interop-tenant-v3-migration-check test:unit
# real Postgres containers (readmodel, event store, contact DB), Docker required
pnpm --filter pagopa-interop-tenant-v3-migration-check test:integration
```

## Maintenance

- **A V3 table is added or renamed:** update `tenantTableChecks` in
  [readModelCheckService.ts](src/services/readModelCheckService.ts) (name,
  primary key columns, ignored columns, value normalizers). The list of tables
  that must exist in the V3 schema follows from it.
- **The V3 readmodel schema** has the same tables as `readmodel_tenant`
  ([tenant.sql](../../docker/readmodel-db/tenant.sql)), without `tenant_mail`.
  Locally it is created from `docker/readmodel-db/tenant_v3.sql`, and the
  integration tests build it from `tenant.sql` (`createV3Schema` in
  [test/utils.ts](test/utils.ts)).
- **The V3 events table** (`tenant_v3.events`, DDL in
  [tenant_v3_events.sql](../tenant-events-v3-converter/sql/tenant_v3_events.sql))
  must exist, or the job fails with `Event tables missing`.
- **The job is temporary:** it is removed at the end of the recovery window.
