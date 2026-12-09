import { KafkaMessage } from "kafkajs";
import { Logger } from "pagopa-interop-commons";
import { ContactId } from "pagopa-interop-models";

import { convertEvent } from "../converter/convertEvent.js";
import { EventStore } from "../eventStore/eventStore.js";
import { TenantEventsV3ConverterError } from "../model/errors.js";
import { SourceEvent, StreamState, TargetEvent } from "../model/events.js";
import { decodeSourceMessage } from "./sourceMessage.js";

type ConsumerStats = {
  processed: number;
  // The V3 written, in dry run only in memory, including those caught up.
  inserted: number;
  // The V3 written before their message, converting the stream history.
  caughtUp: number;
  // The messages whose V3 already existed, verified and reused.
  reused: number;
  contactsCreated: number;
  stateRebuilds: number;
  transitions: Record<string, number>;
  // Dry run only: the anomalies found and the events skipped because their
  // stream was blocked by an earlier anomaly.
  anomalies: Record<string, number>;
  blockedStreams: number;
  skippedBlocked: number;
};

type ConverterConsumerDeps = {
  /** In dry run, a store that keeps the V3 in memory (dryRunEventStore). */
  eventStore: EventStore;
  /** In dry run, it must not persist the contact. */
  createContact: (email: string) => Promise<ContactId>;
  /**
   * Conversion anomalies are counted and block only their stream instead of
   * stopping the consumer.
   */
  dryRun: boolean;
  loggerFor: (source: SourceEvent | undefined) => Logger;
};

/**
 * Converts the messages of the tenant event store topic into V3 events.
 *
 * The source event store, not the topic, is the reference: the topic is
 * partitioned by stream_id, but the events of a stream are not guaranteed to
 * arrive in version order (the Debezium snapshot reads the table in physical
 * order). A message is a trigger to convert its stream up to its version:
 *
 * - the state of each stream is cached in memory; when it is missing or not
 *   at the previous version (restart, rebalance, redelivery, out of order
 *   message) it is rebuilt from the source history of the stream;
 * - while rebuilding, the V3 already persisted are verified and their
 *   contacts reused, while the missing ones are converted and written;
 * - a message whose V3 already exists (redelivered, or caught up by a later
 *   version) is verified and reused.
 */
export function converterConsumerBuilder(deps: ConverterConsumerDeps): {
  processMessage: (message: KafkaMessage) => Promise<void>;
  stats: ConsumerStats;
} {
  const { eventStore, dryRun } = deps;
  const prefix = dryRun ? "[dry-run] " : "";
  const states = new Map<string, StreamState>();
  const blocked = new Set<string>();
  const stats: ConsumerStats = {
    processed: 0,
    inserted: 0,
    caughtUp: 0,
    reused: 0,
    contactsCreated: 0,
    stateRebuilds: 0,
    transitions: {},
    anomalies: {},
    blockedStreams: 0,
    skippedBlocked: 0,
  };

  async function previousState(
    source: SourceEvent,
    logger: Logger
  ): Promise<StreamState | undefined> {
    if (source.version === 0) {
      return undefined;
    }
    const cached = states.get(source.streamId);
    if (cached?.lastVersion === source.version - 1) {
      return cached;
    }
    stats.stateRebuilds++;
    const history = await eventStore.readStreamHistory(
      source.streamId,
      source.version
    );
    const persisted = await eventStore.readTargetEvents(
      history.map((event) => event.sequenceNum)
    );
    // eslint-disable-next-line functional/no-let
    let state: StreamState | undefined;
    const missing: TargetEvent[] = [];
    const missingVersions: number[] = [];
    for (const event of history) {
      const result = await convertEvent(state, event, {
        createContact: deps.createContact,
        existing: persisted.get(event.sequenceNum),
      });
      state = result.state;
      if (!result.reused) {
        missing.push(result.event);
        missingVersions.push(event.version);
      }
      if (result.contactCreated) {
        stats.contactsCreated++;
      }
    }
    await eventStore.insertTargetEvents(missing);
    stats.inserted += missing.length;
    stats.caughtUp += missing.length;
    if (missing.length > 0) {
      // In order streaming never gets here: it means the events of the stream
      // reached the topic out of order or were never published (snapshot,
      // re-snapshot, retention), so it is worth noticing.
      logger.warn(
        `${prefix}Caught up ${missing.length} V3 before their message (versions ${formatVersions(
          missingVersions
        )}), processing version ${source.version}`
      );
    }
    return state;
  }

  async function convert(source: SourceEvent, logger: Logger): Promise<void> {
    const prev = await previousState(source, logger);
    const existing = (
      await eventStore.readTargetEvents([source.sequenceNum])
    ).get(source.sequenceNum);
    const result = await convertEvent(prev, source, {
      createContact: deps.createContact,
      existing,
    });
    // The contact, if any, is already persisted: if this write fails the
    // retry rebuilds the state and creates a new one, leaving it orphan.
    if (!result.reused) {
      await eventStore.insertTargetEvents([result.event]);
    }
    states.set(source.streamId, result.state);

    stats.processed++;
    const transition = `${source.type} v${source.eventVersion} -> ${result.event.type}`;
    stats.transitions[transition] = (stats.transitions[transition] ?? 0) + 1;
    if (result.contactCreated) {
      stats.contactsCreated++;
    }
    if (result.reused) {
      stats.reused++;
    } else {
      stats.inserted++;
    }

    const outcome = result.reused ? "verified the existing V3" : "wrote";
    logger.info(
      `${prefix}${transition}: ${outcome} at sequence_num ${source.sequenceNum}${
        result.contactCreated ? ", new contact" : ""
      }`
    );
  }

  async function processMessage(message: KafkaMessage): Promise<void> {
    // eslint-disable-next-line functional/no-let
    let source: SourceEvent | undefined;
    try {
      source = decodeSourceMessage(message);
      if (blocked.has(source.streamId)) {
        stats.skippedBlocked++;
        deps
          .loggerFor(source)
          .warn(
            `[dry-run] Skipped sequence_num ${source.sequenceNum}: the stream is blocked by an earlier anomaly`
          );
        return;
      }
      await convert(source, deps.loggerFor(source));
    } catch (error) {
      if (source) {
        states.delete(source.streamId);
      }
      if (!dryRun || !(error instanceof TenantEventsV3ConverterError)) {
        throw error;
      }
      stats.anomalies[error.code] = (stats.anomalies[error.code] ?? 0) + 1;
      if (source && !blocked.has(source.streamId)) {
        blocked.add(source.streamId);
        stats.blockedStreams++;
      }
      deps
        .loggerFor(source)
        .warn(`[dry-run] Anomaly at offset ${message.offset}: ${error.detail}`);
    }
  }

  return { processMessage, stats };
}

/** Compacts sorted versions into ranges, e.g. [0, 1, 2, 5] -> "0-2, 5". */
function formatVersions(versions: number[]): string {
  const ranges: string[] = [];
  // eslint-disable-next-line functional/no-let
  let start = versions[0];
  for (const [i, version] of versions.entries()) {
    const next = versions[i + 1];
    if (next !== version + 1) {
      ranges.push(start === version ? `${version}` : `${start}-${version}`);
      start = next;
    }
  }
  return ranges.join(", ");
}
