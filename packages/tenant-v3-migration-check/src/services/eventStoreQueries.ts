import pg from "pg";

import {
  Difference,
  StreamFinalState,
  eventStoreCheck,
} from "./readModelCheckService.js";

function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error("Invalid SQL identifier");
  }
  return `"${identifier}"`;
}

const eventsTable = (schema: string): string =>
  `${quoteIdentifier(schema)}.${quoteIdentifier("events")}`;

/** Event types that delete the tenant (V1 TenantDeleted, V2 maintenance). */
const DELETION_TYPES = ["TenantDeleted", "MaintenanceTenantDeleted"];

/**
 * Source event types the legacy writer consumes without touching the
 * readmodel (V1 SelfcareMappingDeleted), while the V3 writer upserts the
 * tenant and records the event version.
 */
const LEGACY_NOOP_TYPES = ["SelfcareMappingDeleted"];

export async function tableExists(
  client: pg.PoolClient,
  schema: string
): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [eventsTable(schema)]
  );
  return rows[0]?.exists ?? false;
}

/**
 * Compares the source and the V3 event stores by (stream_id, version).
 * The converter preserves sequence_num, correlation_id and log_date: type,
 * event_version and payload legitimately change and are not compared.
 */
export async function compareEventStores(
  client: pg.PoolClient,
  sourceSchema: string,
  v3Schema: string
): Promise<Difference[]> {
  const { rows } = await client.query<{
    stream_id: string;
    version: string;
    kind: "missing" | "unexpected" | "changed";
    columns: string[] | null;
  }>(
    `SELECT COALESCE(s.stream_id, t.stream_id)::text AS stream_id,
            COALESCE(s.version, t.version) AS version,
            CASE WHEN t.stream_id IS NULL THEN 'missing'
                 WHEN s.stream_id IS NULL THEN 'unexpected'
                 ELSE 'changed' END AS kind,
            array_remove(ARRAY[
              CASE WHEN s.sequence_num IS DISTINCT FROM t.sequence_num
                   THEN 'sequence_num' END,
              CASE WHEN s.correlation_id IS DISTINCT FROM t.correlation_id
                   THEN 'correlation_id' END,
              CASE WHEN s.log_date IS DISTINCT FROM t.log_date
                   THEN 'log_date' END
            ], NULL) AS columns
     FROM ${eventsTable(sourceSchema)} s
     FULL OUTER JOIN ${eventsTable(v3Schema)} t
       ON s.stream_id = t.stream_id AND s.version = t.version
     WHERE t.stream_id IS NULL
        OR s.stream_id IS NULL
        OR s.sequence_num IS DISTINCT FROM t.sequence_num
        OR s.correlation_id IS DISTINCT FROM t.correlation_id
        OR s.log_date IS DISTINCT FROM t.log_date
     ORDER BY 1, 2`
  );
  return rows.map(({ stream_id, version, kind, columns }) => {
    const key = `${stream_id}/${version}`;
    switch (kind) {
      case "missing":
        return { check: eventStoreCheck.eventMissingInV3, key };
      case "unexpected":
        return { check: eventStoreCheck.eventUnexpectedInV3, key };
      case "changed":
        return {
          check: eventStoreCheck.eventChanged,
          key,
          columns: columns ?? [],
        };
    }
  });
}

/** The last event of every stream of the source event store. */
export async function readStreamFinalStates(
  client: pg.PoolClient,
  sourceSchema: string
): Promise<StreamFinalState[]> {
  const { rows } = await client.query<{
    stream_id: string;
    version: string;
    deleted: boolean;
    legacy_version: string | null;
  }>(
    `SELECT DISTINCT ON (stream_id)
            stream_id::text AS stream_id,
            version,
            type = ANY($1::text[]) AS deleted,
            MAX(version) FILTER (WHERE type <> ALL($2::text[]))
              OVER (PARTITION BY stream_id) AS legacy_version
     FROM ${eventsTable(sourceSchema)}
     ORDER BY stream_id, version DESC`,
    [DELETION_TYPES, LEGACY_NOOP_TYPES]
  );
  return rows.map(({ stream_id, version, deleted, legacy_version }) => ({
    streamId: stream_id,
    version: Number(version),
    deleted,
    legacyVersion: legacy_version === null ? undefined : Number(legacy_version),
  }));
}
