import { logger } from "pagopa-interop-commons";
import { CorrelationId, generateId } from "pagopa-interop-models";
import pg from "pg";

import { config } from "./config/config.js";
import {
  compareRows,
  readContactIds,
  readTable,
  tenantMailTableExists,
  tenantTables,
} from "./services/readModelCheckService.js";

const loggerInstance = logger({
  serviceName: "tenant-v3-migration-check",
  correlationId: generateId<CorrelationId>(),
});

const readModelPool = new pg.Pool({
  host: config.readModelSQLDbHost,
  port: config.readModelSQLDbPort,
  database: config.readModelSQLDbName,
  user: config.readModelSQLDbUsername,
  password: config.readModelSQLDbPassword,
  ssl: config.readModelSQLDbUseSSL ? { rejectUnauthorized: false } : undefined,
});

const contactPool = new pg.Pool({
  host: config.contactDataDBHost,
  port: config.contactDataDBPort,
  database: config.contactDataDBName,
  user: config.contactDataDBUsername,
  password: config.contactDataDBPassword,
  ssl: config.contactDataDBUseSSL ? { rejectUnauthorized: false } : undefined,
});

async function main(): Promise<void> {
  let differencesCount = 0;

  try {
    if (
      await tenantMailTableExists(
        readModelPool,
        config.TENANT_V3_READMODEL_SQL_DB_SCHEMA
      )
    ) {
      differencesCount++;
      loggerInstance.warn(
        "Differences in tenant readmodel: tenant_mail exists in V3 schema"
      );
    }

    for (const table of tenantTables) {
      if (table === "tenant") {
        const legacyRows = await readTable(
          readModelPool,
          config.readModelSQLDbSchemaTenant,
          table
        );
        const v3Rows = await readTable(
          readModelPool,
          config.TENANT_V3_READMODEL_SQL_DB_SCHEMA,
          table
        );
        const tableDifferences = compareRows(legacyRows, v3Rows, [
          "contact_id",
        ]);
        differencesCount += tableDifferences;
        if (tableDifferences > 0) {
          loggerInstance.warn(
            `Differences in tenant readmodel table ${table}: ${tableDifferences}`
          );
        }

        const contactIds = v3Rows
          .map((row) => row.contact_id)
          .filter((value): value is string => typeof value === "string");
        const resolvedIds = await readContactIds(
          contactPool,
          config.contactDataDBSchema,
          [...new Set(contactIds)]
        );
        for (const contactId of new Set(contactIds)) {
          if (!resolvedIds.has(contactId)) {
            loggerInstance.warn("Tenant contactId not resolved");
          }
        }
      } else {
        const legacyRows = await readTable(
          readModelPool,
          config.readModelSQLDbSchemaTenant,
          table
        );
        const v3Rows = await readTable(
          readModelPool,
          config.TENANT_V3_READMODEL_SQL_DB_SCHEMA,
          table
        );
        const tableDifferences = compareRows(legacyRows, v3Rows);
        differencesCount += tableDifferences;
        if (tableDifferences > 0) {
          loggerInstance.warn(
            `Differences in tenant readmodel table ${table}: ${tableDifferences}`
          );
        }
      }
    }

    if (differencesCount > 0) {
      loggerInstance.error(
        `Tenant V3 migration differences count: ${differencesCount}`
      );
      process.exitCode = 1;
    } else {
      loggerInstance.info("No tenant V3 migration differences found");
    }
  } catch (error) {
    loggerInstance.error(
      `Tenant V3 migration check failed${
        error instanceof Error ? `: ${error.name}` : ""
      }`
    );
    process.exitCode = 1;
  } finally {
    await readModelPool.end();
    await contactPool.end();
  }
}

await main();
