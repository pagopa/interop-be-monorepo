import pg from "pg";

import { RemediationMode } from "./config/config.js";
import { Domain } from "./domains.js";
import { maxAttemptsExceededError, verificationError } from "./errors.js";
import {
  appendEventAtNextVersion,
  listStreamIds,
  readStream,
  readStreams,
  rewritePayloadsKeepingMetadata,
  VersionConflict,
} from "./eventStoreRepository.js";
import { RemediationInput } from "./rules.js";
import { planStream, Remediation, StreamPlan } from "./streamPlanner.js";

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
  beforeAppendingMaintenanceInTransaction?: (
    store: EventStore,
    streamId: string
  ) => Promise<void>;
};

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

export async function runRedactionJob(
  params: RedactionJobParams
): Promise<RedactionSummary> {
  const { pool, stores, input, mode, scanPageSize, logger } = params;
  const summary = emptySummary(mode);

  for (const store of stores) {
    logger.info(`Scanning the ${store.domain.name} event store`);
    let lastStreamIdOfPreviousPage: string | undefined;
    for (;;) {
      const streamIds = await listStreamIds(
        pool,
        store.schema,
        lastStreamIdOfPreviousPage,
        scanPageSize
      );
      if (streamIds.length === 0) {
        break;
      }
      lastStreamIdOfPreviousPage = streamIds.at(-1);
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

        if (plan.kind === "nothingToRemediate") {
          if (plan.alreadyRemediated) {
            summary.streamsAlreadyRemediated++;
          }
          continue;
        }
        summary.streamsToRemediate++;

        if (mode === "dry-run") {
          reportHeadPayloadRewrite(store, plan, summary, logger);
          summary.payloadsUpdated += plan.rewrittenPayloads.length;
          logger.info(
            `Dry run: ${store.domain.name} stream ${streamId} would be remediated, ${plan.rewrittenPayloads.length} payload(s) up to version ${plan.headVersion}`
          );
          continue;
        }

        await replanAndRemediateStreamInTransaction(
          params,
          store,
          streamId,
          summary
        );
      }
    }
  }

  logger.info(
    `Remediation ${input.remediationId} summary: ${JSON.stringify(summary)}`
  );
  return summary;
}

async function replanAndRemediateStreamInTransaction(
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
      const eventsUpToHead = await readStream(client, store.schema, streamId);
      const plan = planStream({
        domain,
        streamId,
        events: eventsUpToHead,
        rules: input.rules,
        remediationId: input.remediationId,
      });
      if (plan.kind === "nothingToRemediate") {
        await client.query("ROLLBACK");
        return;
      }
      reportHeadPayloadRewrite(store, plan, summary, logger);

      const updatedRows = await rewritePayloadsKeepingMetadata(
        client,
        store.schema,
        streamId,
        plan.rewrittenPayloads
      );
      await assertStoredPayloadsArePlanned(client, store, plan, updatedRows);

      await params.beforeAppendingMaintenanceInTransaction?.(store, streamId);
      const maintenanceVersion = await appendEventAtNextVersion(
        client,
        store.schema,
        {
          streamId,
          expectedHeadVersion: plan.headVersion,
          correlationId,
          event: plan.maintenance,
        }
      );
      await client.query("COMMIT");

      summary.streamsRemediated++;
      summary.payloadsUpdated += updatedRows;
      summary.maintenanceEventsInserted++;
      logger.info(
        `Remediated ${domain.name} stream ${streamId}: ${updatedRows} payload(s), ${plan.maintenance.type} at version ${maintenanceVersion}`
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

async function assertStoredPayloadsArePlanned(
  client: pg.PoolClient,
  store: EventStore,
  plan: Remediation,
  updatedRows: number
): Promise<void> {
  const fail = (reason: string): never => {
    throw verificationError(store.domain.name, plan.streamId, reason);
  };
  if (updatedRows !== plan.rewrittenPayloads.length) {
    fail(
      `${updatedRows} rows updated, ${plan.rewrittenPayloads.length} expected`
    );
  }
  const stored = new Map(
    (await readStream(client, store.schema, plan.streamId)).map((event) => [
      event.version,
      event.data,
    ])
  );
  for (const { version, data } of plan.rewrittenPayloads) {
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

function reportHeadPayloadRewrite(
  store: EventStore,
  plan: Remediation,
  summary: RedactionSummary,
  logger: JobLogger
): void {
  if (plan.headPayloadRewritten) {
    summary.headPayloadChanges++;
    logger.warn(
      `The payload at the head version changes too: domain ${store.domain.name}, stream ${plan.streamId}, version ${plan.headVersion}`
    );
  }
}

/* eslint-enable functional/immutable-data */
