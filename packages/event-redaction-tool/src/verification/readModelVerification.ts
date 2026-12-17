import pg from "pg";

import { describeSafely } from "../errors.js";
import { listStreamIds, readStreams } from "../eventStoreRepository.js";
import { EventStore, JobLogger } from "../redactionJob.js";
import { decodeStream, reconstructOrFail } from "../streamPlanner.js";
import { diffPaths } from "./diff.js";
import { entitySchemas, ReadModelLookup } from "./readModelLookup.js";

type VerificationSummary = {
  streamsChecked: number;
  deletedSkipped: number;
  matching: number;
  mismatching: number;
  missingFromReadModel: number;
  reconstructionErrors: number;
};

/* eslint-disable functional/immutable-data */

/**
 * One-off check of the state adapters, separate from the job: rebuilds the
 * state of every stream, without any rule, and compares it with the read
 * model for the entities not deleted. Reports only identifiers and paths.
 */
export async function verifyAgainstReadModel({
  pool,
  stores,
  lookup,
  pageSize,
  logger,
}: {
  pool: pg.Pool;
  stores: readonly EventStore[];
  lookup: ReadModelLookup;
  pageSize: number;
  logger: JobLogger;
}): Promise<VerificationSummary> {
  const summary: VerificationSummary = {
    streamsChecked: 0,
    deletedSkipped: 0,
    matching: 0,
    mismatching: 0,
    missingFromReadModel: 0,
    reconstructionErrors: 0,
  };

  for (const { domain, schema } of stores) {
    let after: string | undefined;
    for (;;) {
      const streamIds = await listStreamIds(pool, schema, after, pageSize);
      if (streamIds.length === 0) {
        break;
      }
      after = streamIds.at(-1);
      const streams = await readStreams(pool, schema, streamIds);

      for (const [streamId, events] of streams) {
        summary.streamsChecked++;
        let reconstruction;
        try {
          reconstruction = reconstructOrFail(
            domain,
            streamId,
            decodeStream(domain, events)
          );
        } catch (error) {
          summary.reconstructionErrors++;
          logger.warn(describeSafely(error));
          continue;
        }
        if (reconstruction.deleted) {
          summary.deletedSkipped++;
          continue;
        }
        const { entityKind, entityId } = reconstruction;
        const stored = await lookup(entityKind, entityId);
        if (stored === undefined) {
          summary.missingFromReadModel++;
          logger.warn(`${entityKind} ${entityId}: missing from the read model`);
          continue;
        }
        const parsed = entitySchemas[entityKind].safeParse(
          reconstruction.entity
        );
        const paths = diffPaths(
          parsed.success ? parsed.data : reconstruction.entity,
          stored.entity
        );
        const headVersion = events.at(-1)?.version;
        if (stored.version !== headVersion) {
          paths.push("<metadata.version>");
        }
        if (paths.length === 0) {
          summary.matching++;
        } else {
          summary.mismatching++;
          logger.warn(
            `${entityKind} ${entityId}: differs at ${paths.join(", ")}`
          );
        }
      }
    }
  }

  logger.info(`Read model verification summary: ${JSON.stringify(summary)}`);
  return summary;
}

/* eslint-enable functional/immutable-data */
