import { logger, ReadModelSQLDbConfig } from "pagopa-interop-commons";
import { makeDrizzleConnectionWithCleanup } from "pagopa-interop-readmodel";
import { z } from "zod";

import {
  EventStoreConnectionConfig,
  EventStoreSchemasConfig,
} from "../config/config.js";
import { describeWithoutPayloadValues } from "../errors.js";
import { eventStorePool } from "../eventStorePool.js";
import { eventStoresInScope } from "../eventStores.js";
import { readModelLookup } from "./readModelLookup.js";
import { verifyAdaptersAgainstReadModel } from "./readModelVerification.js";

const loggerInstance = logger({
  serviceName: "event-redaction-tool-verification",
});

const config = EventStoreConnectionConfig.and(ReadModelSQLDbConfig)
  .and(
    EventStoreSchemasConfig.transform((eventStoreSchemas) => ({
      eventStoreSchemas,
    }))
  )
  .and(
    z
      .object({
        REMEDIATION_SCAN_PAGE_SIZE: z.coerce
          .number()
          .int()
          .positive()
          .default(200),
      })
      .transform((c) => ({ scanPageSize: c.REMEDIATION_SCAN_PAGE_SIZE }))
  )
  .parse(process.env);

const pool = eventStorePool(config);
const { db, cleanup } = makeDrizzleConnectionWithCleanup(config);

try {
  const summary = await verifyAdaptersAgainstReadModel({
    pool,
    stores: eventStoresInScope(config.eventStoreSchemas),
    lookup: readModelLookup(db),
    pageSize: config.scanPageSize,
    logger: loggerInstance,
  });
  if (summary.mismatching > 0 || summary.missingFromReadModel > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  loggerInstance.error(
    `Read model verification failed: ${describeWithoutPayloadValues(error)}`
  );
  process.exitCode = 1;
} finally {
  await Promise.all([pool.end(), cleanup()]);
}
