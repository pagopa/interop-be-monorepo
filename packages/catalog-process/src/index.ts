import { drizzle } from "drizzle-orm/node-postgres";
import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  initDB,
  initFileManager,
  startServer,
  RefreshableInteropToken,
  InteropTokenGenerator,
  createPersonalDataPrevention,
} from "pagopa-interop-commons";
import {
  makeDrizzleConnection,
  catalogReadModelServiceBuilder,
  tenantReadModelServiceBuilder,
  eserviceTemplateReadModelServiceBuilder,
} from "pagopa-interop-readmodel";
import pg from "pg";

import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { catalogServiceBuilder } from "./services/catalogService.js";
import { readModelServiceBuilderSQL } from "./services/readModelServiceSQL.js";

const db = makeDrizzleConnection(config);
const catalogReadModelServiceSQL = catalogReadModelServiceBuilder(db);
const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(db);
const eserviceTemplateReadModelServiceSQL =
  eserviceTemplateReadModelServiceBuilder(db);

const tenantKindHistoryDB = drizzle({
  client: new pg.Pool({
    host: config.tenantKindHistoryDBHost,
    port: config.tenantKindHistoryDBPort,
    database: config.tenantKindHistoryDBName,
    user: config.tenantKindHistoryDBUsername,
    password: config.tenantKindHistoryDBPassword,
    ssl: config.tenantKindHistoryDBUseSSL
      ? { rejectUnauthorized: false }
      : undefined,
  }),
});

const readModelServiceSQL = readModelServiceBuilderSQL(
  db,
  catalogReadModelServiceSQL,
  tenantReadModelServiceSQL,
  eserviceTemplateReadModelServiceSQL,
  tenantKindHistoryDB
);

const catalogService = catalogServiceBuilder(
  initDB({
    username: config.eventStoreDbUsername,
    password: config.eventStoreDbPassword,
    host: config.eventStoreDbHost,
    port: config.eventStoreDbPort,
    database: config.eventStoreDbName,
    schema: config.eventStoreDbSchema,
    useSSL: config.eventStoreDbUseSSL,
  }),
  readModelServiceSQL,
  initFileManager(config),
  createPersonalDataPrevention({
    interopToken: new RefreshableInteropToken(
      new InteropTokenGenerator(config)
    ),
    transport: piiValidatorApi.createPiiValidatorTransport({
      baseUrl: config.piiValidatorUrl,
    }),
  })
);

startServer(await createApp(catalogService), config);
