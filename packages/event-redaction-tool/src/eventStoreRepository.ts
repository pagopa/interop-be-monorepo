import pg from "pg";

import { EncodableEvent } from "./domains.js";
import { PayloadUpdate, StoredEvent } from "./streamPlanner.js";

const PG_UNIQUE_VIOLATION = "23505";
const STREAM_VERSION_CONSTRAINT = "events_stream_id_version_key";

type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

/** `"<schema>".events`, quoting the schema (e.g. "authorization"). */
const eventsTable = (schema: string): string =>
  `"${schema.replaceAll('"', '""')}".events`;

type EventRow = {
  stream_id: string;
  version: string;
  type: string;
  event_version: number;
  data: Buffer;
};

const toStoredEvent = (row: EventRow): StoredEvent => ({
  streamId: row.stream_id,
  version: Number(row.version),
  type: row.type,
  eventVersion: row.event_version,
  data: new Uint8Array(row.data),
});

/** A page of stream ids, in order, after the given one (keyset paging). */
export async function listStreamIds(
  db: Queryable,
  schema: string,
  after: string | undefined,
  limit: number
): Promise<string[]> {
  const { rows } = await db.query<{ stream_id: string }>(
    `SELECT DISTINCT stream_id FROM ${eventsTable(schema)}
     WHERE $1::uuid IS NULL OR stream_id > $1::uuid
     ORDER BY stream_id
     LIMIT $2`,
    [after ?? null, limit]
  );
  return rows.map(({ stream_id }) => stream_id);
}

/** The events of the given streams, ordered by stream and version. */
export async function readStreams(
  db: Queryable,
  schema: string,
  streamIds: readonly string[]
): Promise<Map<string, StoredEvent[]>> {
  const { rows } = await db.query<EventRow>(
    `SELECT stream_id, version, type, event_version, data
     FROM ${eventsTable(schema)}
     WHERE stream_id = ANY($1::uuid[])
     ORDER BY stream_id, version`,
    [streamIds]
  );
  const streams = new Map<string, StoredEvent[]>();
  for (const row of rows) {
    const event = toStoredEvent(row);
    const stream = streams.get(event.streamId) ?? [];
    // eslint-disable-next-line functional/immutable-data
    stream.push(event);
    streams.set(event.streamId, stream);
  }
  return streams;
}

export async function readStream(
  db: Queryable,
  schema: string,
  streamId: string
): Promise<StoredEvent[]> {
  return (await readStreams(db, schema, [streamId])).get(streamId) ?? [];
}

/**
 * Rewrites historical payloads, keeping identity, version and metadata.
 * Returns the number of rows updated.
 */
export async function updatePayloads(
  db: Queryable,
  schema: string,
  streamId: string,
  updates: readonly PayloadUpdate[]
): Promise<number> {
  let updated = 0;
  for (const { version, data } of updates) {
    const result = await db.query(
      `UPDATE ${eventsTable(schema)} SET data = $3
       WHERE stream_id = $1 AND version = $2`,
      [streamId, version, Buffer.from(data)]
    );
    updated += result.rowCount ?? 0;
  }
  return updated;
}

export class VersionConflict extends Error {
  constructor() {
    super("Stream version already exists");
    this.name = "VersionConflict";
  }
}

/**
 * Appends an event at `expectedVersion + 1`. Throws VersionConflict if the
 * stream advanced, as the services do with their optimistic check.
 */
export async function appendEvent(
  db: Queryable,
  schema: string,
  {
    streamId,
    expectedVersion,
    correlationId,
    event,
  }: {
    streamId: string;
    expectedVersion: number;
    correlationId: string;
    event: EncodableEvent;
  }
): Promise<number> {
  const version = expectedVersion + 1;
  try {
    await db.query(
      `INSERT INTO ${eventsTable(schema)}
         (stream_id, version, correlation_id, type, event_version, data)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        streamId,
        version,
        correlationId,
        event.type,
        event.eventVersion,
        Buffer.from(event.messageType.toBinary(event.data)),
      ]
    );
  } catch (error) {
    const { code, constraint } = error as {
      code?: string;
      constraint?: string;
    };
    if (
      code === PG_UNIQUE_VIOLATION &&
      constraint === STREAM_VERSION_CONSTRAINT
    ) {
      throw new VersionConflict();
    }
    throw error;
  }
  return version;
}
