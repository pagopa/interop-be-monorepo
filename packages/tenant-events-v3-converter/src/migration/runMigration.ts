import { Logger } from "pagopa-interop-commons";
import { ContactId } from "pagopa-interop-models";
import pg from "pg";

import { convertEvent } from "../converter/convertEvent.js";
import { SourceEvent, StreamState, TargetEvent } from "../model/events.js";

export type MigrationStats = {
  sourceEvents: number;
  inserted: number;
  reused: number;
  contactsCreated: number;
  streams: number;
  transitions: Record<string, number>;
  durationMs: number;
};

export type MigrationParams = {
  pool: pg.Pool;
  sourceTable: string;
  targetTable: string;
  createContact: (email: string) => Promise<ContactId>;
  pageSize: number;
  logger: Logger;
};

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

// bigint columns come back as strings from pg; log_date is read as text to
// keep its microseconds. No alias shadows sequence_num, used by ORDER BY.
const columns = `sequence_num, stream_id, version, correlation_id, type,
  event_version, data, log_date::text AS log_date`;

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
 * Reads the source event store in sequence_num order and writes one V3 for
 * each source event. Already persisted V3 are verified and reused, so the
 * migration can restart from the beginning after an interruption: the stream
 * states are rebuilt from the source while the contacts are taken from the
 * target. Any anomaly stops the run.
 */
export async function runMigration(
  params: MigrationParams
): Promise<MigrationStats> {
  const { pool, sourceTable, targetTable, pageSize, logger } = params;
  const startedAt = Date.now();
  const states = new Map<string, StreamState>();
  const stats: MigrationStats = {
    sourceEvents: 0,
    inserted: 0,
    reused: 0,
    contactsCreated: 0,
    streams: 0,
    transitions: {},
    durationMs: 0,
  };

  // eslint-disable-next-line functional/no-let
  let cursor = "-1";
  for (;;) {
    const { rows } = await pool.query<EventRow>(
      `SELECT ${columns} FROM ${sourceTable}
       WHERE sequence_num > $1 ORDER BY sequence_num LIMIT $2`,
      [cursor, pageSize]
    );
    if (rows.length === 0) {
      break;
    }
    const first = rows[0].sequence_num;
    const last = rows[rows.length - 1].sequence_num;

    const existingRows = await pool.query<EventRow>(
      `SELECT ${columns} FROM ${targetTable}
       WHERE sequence_num BETWEEN $1 AND $2`,
      [first, last]
    );
    const existing = new Map<string, TargetEvent>(
      existingRows.rows.map((row) => [
        row.sequence_num,
        { ...toEvent(row), eventVersion: 3 },
      ])
    );

    const toInsert: TargetEvent[] = [];
    for (const row of rows) {
      const source = toEvent(row);
      const result = await convertEvent(states.get(source.streamId), source, {
        createContact: params.createContact,
        existing: existing.get(source.sequenceNum),
      });
      states.set(source.streamId, result.state);

      stats.sourceEvents++;
      const key = `${source.type} v${source.eventVersion} -> ${result.event.type}`;
      stats.transitions[key] = (stats.transitions[key] ?? 0) + 1;
      if (result.contactCreated) {
        stats.contactsCreated++;
      }
      if (result.reused) {
        stats.reused++;
      } else {
        toInsert.push(result.event);
      }
    }

    await insertTargetEvents(pool, targetTable, toInsert);
    stats.inserted += toInsert.length;
    cursor = last;

    logger.info(
      `Converted up to sequence_num ${last}: ${stats.sourceEvents} events, ${stats.inserted} inserted, ${stats.reused} reused, ${stats.contactsCreated} contacts created`
    );
  }

  stats.streams = states.size;
  stats.durationMs = Date.now() - startedAt;
  return stats;
}

async function insertTargetEvents(
  pool: pg.Pool,
  targetTable: string,
  events: TargetEvent[]
): Promise<void> {
  if (events.length === 0) {
    return;
  }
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
  // A conflict on sequence_num or (stream_id, version) fails the batch: the
  // existing rows are verified before this point, so it means a concurrent
  // writer and must stop the run.
  await pool.query(
    `INSERT INTO ${targetTable}
     (sequence_num, stream_id, version, correlation_id, type, event_version, data, log_date)
     VALUES ${tuples.join(", ")}`,
    values
  );
}
