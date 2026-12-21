import pg from "pg";

import { EncodableEvent } from "./domains.js";
import { PayloadUpdate, StoredEvent } from "./streamPlanner.js";

const PG_UNIQUE_VIOLATION = "23505";
const STREAM_VERSION_CONSTRAINT = "events_stream_id_version_key";

type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

const quotedEventsTable = (schema: string): string =>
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

export async function listStreamIds(
  db: Queryable,
  schema: string,
  afterStreamId: string | undefined,
  pageSize: number
): Promise<string[]> {
  const { rows } = await db.query<{ stream_id: string }>(
    `SELECT DISTINCT stream_id FROM ${quotedEventsTable(schema)}
     WHERE $1::uuid IS NULL OR stream_id > $1::uuid
     ORDER BY stream_id
     LIMIT $2`,
    [afterStreamId ?? null, pageSize]
  );
  return rows.map(({ stream_id }) => stream_id);
}

export async function readStreams(
  db: Queryable,
  schema: string,
  streamIds: readonly string[]
): Promise<Map<string, StoredEvent[]>> {
  const { rows } = await db.query<EventRow>(
    `SELECT stream_id, version, type, event_version, data
     FROM ${quotedEventsTable(schema)}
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

export async function rewritePayloadsKeepingMetadata(
  db: Queryable,
  schema: string,
  streamId: string,
  payloads: readonly PayloadUpdate[]
): Promise<number> {
  let updatedRows = 0;
  for (const { version, data } of payloads) {
    const result = await db.query(
      `UPDATE ${quotedEventsTable(schema)} SET data = $3
       WHERE stream_id = $1 AND version = $2`,
      [streamId, version, Buffer.from(data)]
    );
    updatedRows += result.rowCount ?? 0;
  }
  return updatedRows;
}

export class VersionConflict extends Error {
  constructor() {
    super("The stream advanced past the expected head version");
    this.name = "VersionConflict";
  }
}

export async function appendEventAtNextVersion(
  db: Queryable,
  schema: string,
  {
    streamId,
    expectedHeadVersion,
    correlationId,
    event,
  }: {
    streamId: string;
    expectedHeadVersion: number;
    correlationId: string;
    event: EncodableEvent;
  }
): Promise<number> {
  const version = expectedHeadVersion + 1;
  try {
    await db.query(
      `INSERT INTO ${quotedEventsTable(schema)}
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
