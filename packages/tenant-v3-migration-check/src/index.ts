import { logger } from "pagopa-interop-commons";
import { CorrelationId, generateId } from "pagopa-interop-models";
import pg from "pg";

import { config } from "./config/config.js";
import { describeError, logDifferences } from "./report.js";
import { runMigrationCheck } from "./services/migrationCheck.js";

const loggerInstance = logger({
  serviceName: "tenant-v3-migration-check",
  correlationId: generateId<CorrelationId>(),
});

function makePool(
  host: string,
  port: number,
  database: string,
  user: string,
  password: string,
  useSSL: boolean
): pg.Pool {
  return new pg.Pool({
    host,
    port,
    database,
    user,
    password,
    ssl: useSSL ? { rejectUnauthorized: false } : undefined,
  });
}

const readModelPool = makePool(
  config.readModelSQLDbHost,
  config.readModelSQLDbPort,
  config.readModelSQLDbName,
  config.readModelSQLDbUsername,
  config.readModelSQLDbPassword,
  config.readModelSQLDbUseSSL
);

const contactPool = makePool(
  config.contactDataDBHost,
  config.contactDataDBPort,
  config.contactDataDBName,
  config.contactDataDBUsername,
  config.contactDataDBPassword,
  config.contactDataDBUseSSL
);

const eventStorePool = makePool(
  config.eventStoreDbHost,
  config.eventStoreDbPort,
  config.eventStoreDbName,
  config.eventStoreDbUsername,
  // EventStoreConfig URI-encodes the password for connection strings
  decodeURIComponent(config.eventStoreDbPassword),
  config.eventStoreDbUseSSL
);

async function main(): Promise<void> {
  let readModelClient: pg.PoolClient | undefined;
  let contactClient: pg.PoolClient | undefined;
  let eventStoreClient: pg.PoolClient | undefined;
  try {
    readModelClient = await readModelPool.connect();
    contactClient = await contactPool.connect();
    eventStoreClient = await eventStorePool.connect();
    const differences = await runMigrationCheck(
      readModelClient,
      contactClient,
      eventStoreClient,
      {
        legacySchema: config.readModelSQLDbSchemaTenant,
        v3Schema: config.readModelSQLDbSchemaTenantV3,
        contactSchema: config.contactDataDBSchema,
        eventStoreSchema: config.eventStoreDbSchema,
        eventStoreV3Schema: config.targetEventStoreDbSchema,
        checkTenantMailInV3Schema: config.checkTenantMailInV3Schema,
      }
    );

    if (differences.length > 0) {
      logDifferences(loggerInstance, differences);
      loggerInstance.error(
        `Tenant V3 migration differences count: ${differences.length}`
      );
      process.exitCode = 1;
    } else {
      loggerInstance.info("No tenant V3 migration differences found");
    }
  } catch (error) {
    loggerInstance.error(
      `Tenant V3 migration check failed: ${describeError(error)}`
    );
    process.exitCode = 1;
  } finally {
    readModelClient?.release();
    contactClient?.release();
    eventStoreClient?.release();
    await readModelPool.end();
    await contactPool.end();
    await eventStorePool.end();
  }
}

await main();
