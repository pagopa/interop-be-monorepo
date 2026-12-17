import { IMessageType } from "@protobuf-ts/runtime";
import pg from "pg";
import { afterAll, afterEach, inject } from "vitest";

import { EventStoreSchemasConfig } from "../src/config/config.js";
import { eventStoresInScope } from "../src/eventStores.js";
import { JobLogger } from "../src/redactionJob.js";
import { StoredEvent } from "../src/streamPlanner.js";

const config = inject("eventStoreConfig");
if (config === undefined) {
  throw new Error("Event store config not provided by the global setup");
}

export const pool = new pg.Pool({
  host: config.eventStoreDbHost,
  database: config.eventStoreDbName,
  user: config.eventStoreDbUsername,
  password: config.eventStoreDbPassword,
  port: config.eventStoreDbPort,
});

export const schemas: EventStoreSchemasConfig = {
  eservice: "catalog",
  agreement: "agreement",
  purpose: "purpose",
  attribute: "attribute",
  authorization: "authorization",
  delegation: "delegation",
  eserviceTemplate: "eservice_template",
  purposeTemplate: "purpose_template",
};

export const stores = eventStoresInScope(schemas);

afterEach(async () => {
  for (const schema of Object.values(schemas)) {
    await pool.query(`TRUNCATE "${schema}".events`);
  }
});

afterAll(async () => {
  await pool.end();
});

export async function insertEvent<T extends object>(
  schema: string,
  {
    streamId,
    version,
    type,
    eventVersion,
    messageType,
    data,
  }: {
    streamId: string;
    version: number;
    type: string;
    eventVersion: number;
    messageType: IMessageType<T>;
    data: T;
  }
): Promise<void> {
  await pool.query(
    `INSERT INTO "${schema}".events
       (stream_id, version, correlation_id, type, event_version, data)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      streamId,
      version,
      "test",
      type,
      eventVersion,
      Buffer.from(messageType.toBinary(data)),
    ]
  );
}

export async function readEvents(
  schema: string,
  streamId: string
): Promise<
  Array<StoredEvent & { correlationId: string | null; sequenceNum: number }>
> {
  const { rows } = await pool.query<{
    sequence_num: string;
    stream_id: string;
    version: string;
    correlation_id: string | null;
    type: string;
    event_version: number;
    data: Buffer;
  }>(
    `SELECT sequence_num, stream_id, version, correlation_id, type, event_version, data
     FROM "${schema}".events WHERE stream_id = $1 ORDER BY version`,
    [streamId]
  );
  return rows.map((row) => ({
    sequenceNum: Number(row.sequence_num),
    streamId: row.stream_id,
    version: Number(row.version),
    correlationId: row.correlation_id,
    type: row.type,
    eventVersion: row.event_version,
    data: new Uint8Array(row.data),
  }));
}

/** A logger that records the messages, to check what is logged. */
export function recordingLogger(): JobLogger & { messages: string[] } {
  const messages: string[] = [];
  return {
    messages,
    // eslint-disable-next-line functional/immutable-data
    info: (message) => messages.push(message),
    // eslint-disable-next-line functional/immutable-data
    warn: (message) => messages.push(message),
  };
}
