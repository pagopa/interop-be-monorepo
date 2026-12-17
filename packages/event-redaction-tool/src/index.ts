import { logger } from "pagopa-interop-commons";
import { generateId } from "pagopa-interop-models";

import { EventRedactionToolConfig } from "./config/config.js";
import { describeSafely } from "./errors.js";
import { eventStorePool } from "./eventStorePool.js";
import { eventStoresInScope } from "./eventStores.js";
import { runRedactionJob } from "./redactionJob.js";
import { loadRemediationInput } from "./rules.js";

const loggerInstance = logger({ serviceName: "event-redaction-tool" });

const config = EventRedactionToolConfig.parse(process.env);
const pool = eventStorePool(config);

try {
  // The rules are never logged: only the remediation id.
  const input = await loadRemediationInput(config.remediationInputPath);
  loggerInstance.info(
    `Starting remediation ${input.remediationId} in ${config.remediationMode} mode with ${input.rules.length} rule(s)`
  );
  await runRedactionJob({
    pool,
    stores: eventStoresInScope(config.eventStoreSchemas),
    input,
    mode: config.remediationMode,
    maxAttemptsPerStream: config.maxAttemptsPerStream,
    scanPageSize: config.scanPageSize,
    correlationId: generateId(),
    logger: loggerInstance,
  });
} catch (error) {
  loggerInstance.error(`Event redaction failed: ${describeSafely(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
