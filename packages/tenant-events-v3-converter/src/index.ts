import { randomUUID } from "crypto";
import { describeError, logger } from "pagopa-interop-commons";
import {
  connectContactDB,
  insertContact,
} from "pagopa-interop-contact-data-db-models";
import { ContactId, unsafeBrandId } from "pagopa-interop-models";
import pg from "pg";

import { config } from "./config/config.js";
import { runMigration } from "./migration/runMigration.js";

const loggerInstance = logger({ serviceName: "tenant-events-v3-converter" });

const pool = new pg.Pool({
  host: config.eventStoreDbHost,
  database: config.eventStoreDbName,
  user: config.eventStoreDbUsername,
  password: decodeURIComponent(config.eventStoreDbPassword),
  port: config.eventStoreDbPort,
  ssl: config.eventStoreDbUseSSL ? { rejectUnauthorized: false } : undefined,
});
const contactDB = connectContactDB(config);

try {
  const stats = await runMigration({
    pool,
    sourceTable: `${config.eventStoreDbSchema}.events`,
    targetTable: `${config.targetEventStoreDbSchema}.events`,
    pageSize: config.migrationPageSize,
    logger: loggerInstance,
    createContact: async (email: string): Promise<ContactId> => {
      const id = unsafeBrandId<ContactId>(randomUUID());
      await insertContact(contactDB, id, email);
      return id;
    },
  });
  loggerInstance.info(
    `Tenant events V3 conversion completed: ${JSON.stringify(stats, null, 2)}`
  );
} catch (error) {
  loggerInstance.error(
    `Tenant events V3 conversion failed: ${describeError(error)}`
  );
  process.exitCode = 1;
} finally {
  await Promise.all([pool.end(), contactDB.$client.end()]);
}
