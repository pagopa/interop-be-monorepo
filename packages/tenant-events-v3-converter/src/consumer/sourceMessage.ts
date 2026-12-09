import { KafkaMessage } from "kafkajs";
import { z } from "zod";

import { normalizeLogDate } from "../eventStore/eventStore.js";
import { invalidSourceMessage } from "../model/errors.js";
import { SourceEvent } from "../model/events.js";

// The raw row of `tenant.events` as written by Debezium (JsonConverter
// without schemas, binary.handling.mode=hex). The payload is not decoded
// here: the converter needs the original bytes.
const DebeziumEventRow = z.object({
  op: z.enum(["c", "r"]),
  after: z.object({
    sequence_num: z.number().int().nonnegative(),
    stream_id: z.string().uuid(),
    version: z.number().int().nonnegative(),
    correlation_id: z.string().nullish(),
    type: z.string(),
    event_version: z.number().int(),
    data: z.string().regex(/^(?:[0-9a-fA-F]{2})*$/),
    log_date: z.string(),
  }),
});

/**
 * Reads a source event from a Debezium message of the tenant event store.
 * Errors report only the failing paths, never the values: the payload holds
 * addresses.
 */
export function decodeSourceMessage(message: KafkaMessage): SourceEvent {
  if (message.value === null) {
    throw invalidSourceMessage("missing value");
  }
  // eslint-disable-next-line functional/no-let
  let json: unknown;
  try {
    json = JSON.parse(message.value.toString());
  } catch {
    throw invalidSourceMessage("value is not JSON");
  }
  const parsed = DebeziumEventRow.safeParse(json);
  if (!parsed.success) {
    const paths = parsed.error.issues.map((issue) => issue.path.join("."));
    throw invalidSourceMessage(`invalid fields [${paths.join(", ")}]`);
  }
  const row = parsed.data.after;
  const logDate = normalizeLogDate(row.log_date);
  if (logDate === undefined) {
    throw invalidSourceMessage(
      `unsupported log_date format at sequence_num ${row.sequence_num}`
    );
  }
  return {
    sequenceNum: String(row.sequence_num),
    streamId: row.stream_id,
    version: row.version,
    correlationId: row.correlation_id ?? null,
    type: row.type,
    eventVersion: row.event_version,
    data: Buffer.from(row.data, "hex"),
    logDate,
  };
}
