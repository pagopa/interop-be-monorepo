import pg from "pg";

import {
  compareEventStores,
  readStreamFinalStates,
  tableExists as eventsTableExists,
} from "./eventStoreQueries.js";
import {
  Difference,
  ProjectionTenant,
  checkContacts,
  checkFinalVersions,
  diffRows,
  findDuplicatedSelfcareIds,
  otherCheck,
  projectionName,
  requiredV3Tables,
  tenantTableChecks,
} from "./readModelCheckService.js";
import {
  readContactEmails,
  readLegacyContactEmails,
  readTable,
  readV3TenantActiveContacts,
  tableExists,
} from "./readModelQueries.js";

type MigrationCheckSchemas = {
  legacySchema: string;
  v3Schema: string;
  contactSchema: string;
  /** Source event store schema (tenant.events). */
  eventStoreSchema: string;
  /** V3 event store schema (tenant_v3.events). */
  eventStoreV3Schema: string;
  /** Reports a tenant_mail table in the V3 schema. Default: false. */
  checkTenantMailInV3Schema?: boolean;
};

const toProjectionTenants = (
  rows: Array<Record<string, unknown>>
): ProjectionTenant[] =>
  rows.map((row) => ({
    id: String(row.id),
    metadataVersion: Number(row.metadata_version),
  }));

async function ensureEventStoresAreReady(
  client: pg.PoolClient,
  schemas: string[]
): Promise<void> {
  const missing: string[] = [];
  for (const schema of schemas) {
    if (!(await eventsTableExists(client, schema))) {
      missing.push(`${schema}.events`);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Event tables missing: ${missing.join(", ")}`);
  }
}

async function ensureV3SchemaIsReady(
  client: pg.PoolClient,
  v3Schema: string
): Promise<void> {
  const missing: string[] = [];
  for (const table of requiredV3Tables) {
    if (!(await tableExists(client, v3Schema, table))) {
      missing.push(table);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Tables missing in schema ${v3Schema}: ${missing.join(", ")}`
    );
  }
}

/**
 * Compares the legacy tenant readmodel with the V3 one and verifies the V3
 * contact references. Returns all the differences found.
 *
 * It also compares the source and V3 event stores and checks that both
 * projections are at the final version of every stream.
 *
 * The readmodel reads happen in one REPEATABLE READ snapshot, and so do the
 * event store reads: the data keeps moving during the replay and a
 * table-by-table read could mix different progresses. The two databases
 * cannot share a snapshot: run the check when the writers are caught up.
 */
export async function runMigrationCheck(
  readModelClient: pg.PoolClient,
  contactClient: pg.PoolClient,
  eventStoreClient: pg.PoolClient,
  {
    legacySchema,
    v3Schema,
    contactSchema,
    eventStoreSchema,
    eventStoreV3Schema,
    checkTenantMailInV3Schema = false,
  }: MigrationCheckSchemas
): Promise<Difference[]> {
  if (legacySchema === v3Schema) {
    throw new Error(
      `Legacy and V3 readmodel schemas must differ (both are ${legacySchema})`
    );
  }
  if (eventStoreSchema === eventStoreV3Schema) {
    throw new Error(
      `Source and V3 event store schemas must differ (both are ${eventStoreSchema})`
    );
  }
  try {
    await eventStoreClient.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
    );
    await readModelClient.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
    );
    await ensureEventStoresAreReady(eventStoreClient, [
      eventStoreSchema,
      eventStoreV3Schema,
    ]);
    await ensureV3SchemaIsReady(readModelClient, v3Schema);

    const differences: Difference[] = [
      ...(await compareEventStores(
        eventStoreClient,
        eventStoreSchema,
        eventStoreV3Schema
      )),
    ];
    const finalStates = await readStreamFinalStates(
      eventStoreClient,
      eventStoreSchema
    );

    if (
      checkTenantMailInV3Schema &&
      (await tableExists(readModelClient, v3Schema, "tenant_mail"))
    ) {
      differences.push({
        check: otherCheck.tenantMailInV3Schema,
        key: v3Schema,
      });
    }

    const legacyNoOpTenants = new Set(
      finalStates
        .filter(
          ({ legacyVersion, version }) =>
            legacyVersion !== undefined && legacyVersion !== version
        )
        .map(({ streamId }) => streamId)
    );

    let legacyTenantRows: Awaited<ReturnType<typeof readTable>> = [];
    let v3TenantRows: Awaited<ReturnType<typeof readTable>> = [];
    for (const check of tenantTableChecks) {
      const legacyRows = await readTable(
        readModelClient,
        legacySchema,
        check.name
      );
      if (check.name === "tenant") {
        legacyTenantRows = legacyRows;
      }
      const v3Rows = await readTable(readModelClient, v3Schema, check.name);
      if (check.name === "tenant") {
        v3TenantRows = v3Rows;
      }
      differences.push(
        ...diffRows(check, legacyRows, v3Rows, legacyNoOpTenants)
      );
    }

    differences.push(
      ...checkFinalVersions(
        projectionName.legacy,
        finalStates,
        toProjectionTenants(legacyTenantRows)
      ),
      ...checkFinalVersions(
        projectionName.v3,
        finalStates,
        toProjectionTenants(v3TenantRows)
      )
    );

    const v3Tenants = await readV3TenantActiveContacts(
      readModelClient,
      v3Schema
    );
    const legacyContactEmails = await readLegacyContactEmails(
      readModelClient,
      legacySchema
    );
    const contactIds = [
      ...new Set(
        v3Tenants
          .map(({ contactId }) => contactId)
          .filter((id): id is string => id !== null)
      ),
    ];
    const contactEmails = await readContactEmails(
      contactClient,
      contactSchema,
      contactIds
    );

    differences.push(
      ...checkContacts(
        v3Tenants,
        legacyContactEmails,
        new Set(legacyTenantRows.map((row) => String(row.id))),
        contactEmails
      ),
      ...findDuplicatedSelfcareIds(v3Tenants)
    );
    return differences;
  } finally {
    await readModelClient.query("ROLLBACK").catch(() => undefined);
    await eventStoreClient.query("ROLLBACK").catch(() => undefined);
  }
}
