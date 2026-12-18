import pg from "pg";

import { SourceEvent, TargetEvent } from "../model/events.js";

type EventRow = {
  sequence_num: string;
  stream_id: string;
  version: string;
  correlation_id: string | null;
  type: string;
  event_version: number;
  data: Buffer;
  log_date: string;
};

// bigint columns come back as strings from pg. log_date is read as text, in
// the canonical form of normalizeLogDate, to keep its microseconds and to
// compare it with the log_date of the Kafka messages. No alias shadows
// sequence_num, used by ORDER BY.
const columns = `sequence_num, stream_id, version, correlation_id, type,
  event_version, data,
  to_char(log_date AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS log_date`;

function toEvent(row: EventRow): SourceEvent {
  return {
    sequenceNum: row.sequence_num,
    streamId: row.stream_id,
    version: Number(row.version),
    correlationId: row.correlation_id,
    type: row.type,
    eventVersion: row.event_version,
    data: row.data,
    logDate: row.log_date,
  };
}

/**
 * Normalizes a UTC timestamp, as written by pg or by Debezium (ZonedTimestamp
 * drops the trailing zeros of the fraction), into
 * YYYY-MM-DDTHH:MM:SS.ffffffZ. Returns undefined for any other format.
 */
export function normalizeLogDate(value: string): string | undefined {
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|[+-]00(?::?00)?)$/.exec(
      value
    );
  if (!match) {
    return undefined;
  }
  const [, date, time, fraction = ""] = match;
  return `${date}T${time}.${fraction.padEnd(6, "0")}Z`;
}

/**
 * The reads and writes the converter needs on the source (`tenant.events`)
 * and target (`tenant_v3.events`) event stores.
 */
export type EventStore = {
  /** The source events of a stream with version lower than `beforeVersion`. */
  readStreamHistory: (
    streamId: string,
    beforeVersion: number
  ) => Promise<SourceEvent[]>;
  /** The persisted V3 with the given sequence_nums, by sequence_num. */
  readTargetEvents: (
    sequenceNums: string[]
  ) => Promise<Map<string, TargetEvent>>;
  /**
   * Inserts the V3. A conflict on sequence_num or (stream_id, version) fails
   * the whole batch: the existing rows are verified before writing, so it
   * means a concurrent writer and must stop the conversion.
   */
  insertTargetEvents: (events: TargetEvent[]) => Promise<void>;
};

// 8 parameters per row: well below the 65535 of a statement.
const insertChunkSize = 1000;

export function eventStoreBuilder(
  pool: pg.Pool,
  sourceTable: string,
  targetTable: string
): EventStore {
  const insertChunk = async (
    client: pg.PoolClient,
    events: TargetEvent[]
  ): Promise<void> => {
    const values: unknown[] = [];
    const tuples = events.map((event, i) => {
      values.push(
        event.sequenceNum,
        event.streamId,
        event.version,
        event.correlationId,
        event.type,
        event.eventVersion,
        Buffer.from(event.data),
        event.logDate
      );
      const base = i * 8;
      return `($${base + 1}::bigint, $${base + 2}::uuid, $${base + 3}::bigint, $${
        base + 4
      }, $${base + 5}, $${base + 6}::int, $${base + 7}::bytea, $${
        base + 8
      }::timestamptz)`;
    });
    await client.query(
      `INSERT INTO ${targetTable}
       (sequence_num, stream_id, version, correlation_id, type, event_version, data, log_date)
       VALUES ${tuples.join(", ")}`,
      values
    );
  };

  return {
    async readStreamHistory(streamId, beforeVersion) {
      const { rows } = await pool.query<EventRow>(
        `SELECT ${columns} FROM ${sourceTable}
         WHERE stream_id = $1 AND version < $2 ORDER BY version`,
        [streamId, beforeVersion]
      );
      return rows.map(toEvent);
    },

    async readTargetEvents(sequenceNums) {
      if (sequenceNums.length === 0) {
        return new Map();
      }
      const { rows } = await pool.query<EventRow>(
        `SELECT ${columns} FROM ${targetTable}
         WHERE sequence_num = ANY($1::bigint[])`,
        [sequenceNums]
      );
      return new Map(
        rows.map((row) => [
          row.sequence_num,
          { ...toEvent(row), eventVersion: 3 },
        ])
      );
    },

    async insertTargetEvents(events) {
      if (events.length === 0) {
        return;
      }
      // One statement per chunk, to stay below the 65535 parameters of a
      // statement, all in one transaction, so the batch is written or not.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (
          // eslint-disable-next-line functional/no-let
          let start = 0;
          start < events.length;
          start += insertChunkSize
        ) {
          await insertChunk(
            client,
            events.slice(start, start + insertChunkSize)
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

/**
 * For the dry run: writes the V3 in memory, over the real target that is only
 * read, so that the conversion follows the same path as a real one.
 */
export function dryRunEventStore(eventStore: EventStore): EventStore {
  const written = new Map<string, TargetEvent>();
  return {
    readStreamHistory: eventStore.readStreamHistory,
    async readTargetEvents(sequenceNums) {
      const persisted = await eventStore.readTargetEvents(
        sequenceNums.filter((n) => !written.has(n))
      );
      for (const n of sequenceNums) {
        const event = written.get(n);
        if (event) {
          persisted.set(n, event);
        }
      }
      return persisted;
    },
    async insertTargetEvents(events) {
      for (const event of events) {
        if (written.has(event.sequenceNum)) {
          throw new Error(
            `Duplicate V3 at sequence_num ${event.sequenceNum} in dry run`
          );
        }
      }
      // Detects the conflicts a real insert would find on the target.
      const persisted = await eventStore.readTargetEvents(
        events.map((event) => event.sequenceNum)
      );
      if (persisted.size > 0) {
        throw new Error(
          `V3 already persisted at sequence_num ${[...persisted.keys()].join(", ")}`
        );
      }
      for (const event of events) {
        written.set(event.sequenceNum, event);
      }
    },
  };
}
