import pg from "pg";

import { RemediationMode } from "./config/config.js";
import { Domain } from "./domains.js";
import { maxAttemptsExceededError, verificationError } from "./errors.js";
import {
  appendEvent,
  listStreamIds,
  readStream,
  readStreams,
  updatePayloads,
  VersionConflict,
} from "./eventStoreRepository.js";
import { RemediationInput } from "./rules.js";
import { planStream, StreamPlan } from "./streamPlanner.js";

export type JobLogger = {
  info: (message: string) => void;
  warn: (message: string) => void;
};

export type EventStore = { domain: Domain; schema: string };

export type RedactionJobParams = {
  pool: pg.Pool;
  stores: readonly EventStore[];
  input: RemediationInput;
  mode: RemediationMode;
  maxAttemptsPerStream: number;
  scanPageSize: number;
  correlationId: string;
  logger: JobLogger;
  /** Test hook, called in the transaction right before the maintenance. */
  beforeAppend?: (store: EventStore, streamId: string) => Promise<void>;
};

/** Counters of a run: no values, no rules, only numbers. */
type RedactionSummary = {
  mode: RemediationMode;
  streamsScanned: number;
  eventsScanned: number;
  streamsToRemediate: number;
  streamsRemediated: number;
  payloadsUpdated: number;
  maintenanceEventsInserted: number;
  streamsAlreadyRemediated: number;
  outOfAllowlistOccurrences: number;
  headPayloadChanges: number;
  versionConflicts: number;
};

const emptySummary = (mode: RemediationMode): RedactionSummary => ({
  mode,
  streamsScanned: 0,
  eventsScanned: 0,
  streamsToRemediate: 0,
  streamsRemediated: 0,
  payloadsUpdated: 0,
  maintenanceEventsInserted: 0,
  streamsAlreadyRemediated: 0,
  outOfAllowlistOccurrences: 0,
  headPayloadChanges: 0,
  versionConflicts: 0,
});

/* eslint-disable functional/immutable-data */

/**
 * Scans every stream of every event store in scope and, in apply mode,
 * remediates the streams that contain the searched texts in allowlisted
 * fields: one transaction per stream. The scan only detects the streams:
 * each transaction reads its stream again and plans on what it read.
 *
 * Stops at the first non-retryable error, or when a stream exhausts its
 * attempts: the streams already committed stay remediated and a rerun
 * with the same input finds the rest.
 */
export async function runRedactionJob(
  params: RedactionJobParams
): Promise<RedactionSummary> {
  const { pool, stores, input, mode, scanPageSize, logger } = params;
  const summary = emptySummary(mode);

  for (const store of stores) {
    logger.info(`Scanning the ${store.domain.name} event store`);
    let after: string | undefined;
    for (;;) {
      const streamIds = await listStreamIds(
        pool,
        store.schema,
        after,
        scanPageSize
      );
      if (streamIds.length === 0) {
        break;
      }
      after = streamIds.at(-1);
      const streams = await readStreams(pool, store.schema, streamIds);

      for (const [streamId, events] of streams) {
        summary.streamsScanned++;
        summary.eventsScanned += events.length;
        const plan = planStream({
          domain: store.domain,
          streamId,
          events,
          rules: input.rules,
          remediationId: input.remediationId,
        });
        reportOutOfAllowlist(store, plan, summary, logger);

        if (plan.maintenance === undefined) {
          if (plan.alreadyRemediated) {
            summary.streamsAlreadyRemediated++;
          }
          continue;
        }
        summary.streamsToRemediate++;

        if (mode === "dry-run") {
          reportHeadPayloadChange(store, plan, summary, logger);
          summary.payloadsUpdated += plan.updates.length;
          logger.info(
            `Dry run: ${store.domain.name} stream ${streamId} would be remediated, ${plan.updates.length} payload(s) up to version ${plan.headVersion}`
          );
          continue;
        }

        await remediateStream(params, store, streamId, summary);
      }
    }
  }

  logger.info(
    `Remediation ${input.remediationId} summary: ${JSON.stringify(summary)}`
  );
  return summary;
}

async function remediateStream(
  params: RedactionJobParams,
  store: EventStore,
  streamId: string,
  summary: RedactionSummary
): Promise<void> {
  const { pool, input, maxAttemptsPerStream, correlationId, logger } = params;
  const domain = store.domain;

  for (let attempt = 1; attempt <= maxAttemptsPerStream; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Fix the version to treat: the head V read in this transaction.
      const events = await readStream(client, store.schema, streamId);
      const plan = planStream({
        domain,
        streamId,
        events,
        rules: input.rules,
        remediationId: input.remediationId,
      });
      if (plan.maintenance === undefined) {
        // Already remediated in the meantime.
        await client.query("ROLLBACK");
        return;
      }
      reportHeadPayloadChange(store, plan, summary, logger);

      const updated = await updatePayloads(
        client,
        store.schema,
        streamId,
        plan.updates
      );
      await verifyUpdates(client, store, plan, updated);

      await params.beforeAppend?.(store, streamId);
      const maintenanceVersion = await appendEvent(client, store.schema, {
        streamId,
        expectedVersion: plan.headVersion,
        correlationId,
        event: plan.maintenance,
      });
      await client.query("COMMIT");

      summary.streamsRemediated++;
      summary.payloadsUpdated += updated;
      summary.maintenanceEventsInserted++;
      logger.info(
        `Remediated ${domain.name} stream ${streamId}: ${updated} payload(s), ${plan.maintenance.type} at version ${maintenanceVersion}`
      );
      return;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (!(error instanceof VersionConflict)) {
        throw error;
      }
      summary.versionConflicts++;
      logger.warn(
        `Version conflict on ${domain.name} stream ${streamId}: attempt ${attempt} of ${maxAttemptsPerStream}, retrying on the updated stream`
      );
    } finally {
      client.release();
    }
  }
  throw maxAttemptsExceededError(domain.name, streamId, maxAttemptsPerStream);
}

/** Checks, in the transaction, that the stored payloads are the planned ones. */
async function verifyUpdates(
  client: pg.PoolClient,
  store: EventStore,
  plan: StreamPlan,
  updated: number
): Promise<void> {
  const fail = (reason: string): never => {
    throw verificationError(store.domain.name, plan.streamId, reason);
  };
  if (updated !== plan.updates.length) {
    fail(`${updated} rows updated, ${plan.updates.length} expected`);
  }
  const stored = new Map(
    (await readStream(client, store.schema, plan.streamId)).map((event) => [
      event.version,
      event.data,
    ])
  );
  for (const { version, data } of plan.updates) {
    const actual = stored.get(version);
    if (
      actual === undefined ||
      !Buffer.from(actual).equals(Buffer.from(data))
    ) {
      fail(`payload at version ${version} differs from the planned one`);
    }
  }
}

function reportOutOfAllowlist(
  store: EventStore,
  plan: StreamPlan,
  summary: RedactionSummary,
  logger: JobLogger
): void {
  for (const { version, qualifiedField, path } of plan.outOfAllowlist) {
    summary.outOfAllowlistOccurrences++;
    logger.warn(
      `Searched text in a field not subject to replacement, left unchanged: domain ${store.domain.name}, stream ${plan.streamId}, version ${version}, field ${qualifiedField}, path ${path}`
    );
  }
}

function reportHeadPayloadChange(
  store: EventStore,
  plan: StreamPlan,
  summary: RedactionSummary,
  logger: JobLogger
): void {
  if (plan.headPayloadChanged) {
    summary.headPayloadChanges++;
    logger.warn(
      `The payload at the head version changes too: domain ${store.domain.name}, stream ${plan.streamId}, version ${plan.headVersion}`
    );
  }
}

/* eslint-enable functional/immutable-data */
