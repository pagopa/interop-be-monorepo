import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  initDB,
  startServer,
  RefreshableInteropToken,
  InteropTokenGenerator,
  createPersonalDataPrevention,
} from "pagopa-interop-commons";
import {
  agreementReadModelServiceBuilder,
  catalogReadModelServiceBuilder,
  delegationReadModelServiceBuilder,
  makeDrizzleConnection,
  tenantReadModelServiceBuilder,
} from "pagopa-interop-readmodel";

import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { delegationServiceBuilder } from "./services/delegationService.js";
import { readModelServiceBuilderSQL } from "./services/readModelServiceSQL.js";

const readModelDB = makeDrizzleConnection(config);
const delegationReadModelServiceSQL =
  delegationReadModelServiceBuilder(readModelDB);
const catalogReadModelServiceSQL = catalogReadModelServiceBuilder(readModelDB);
const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(readModelDB);
const agreementReadModelServiceSQL =
  agreementReadModelServiceBuilder(readModelDB);

const readModelServiceSQL = readModelServiceBuilderSQL({
  readModelDB,
  delegationReadModelServiceSQL,
  catalogReadModelServiceSQL,
  tenantReadModelServiceSQL,
  agreementReadModelServiceSQL,
});

const service = delegationServiceBuilder(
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
  createPersonalDataPrevention({
    interopToken: new RefreshableInteropToken(
      new InteropTokenGenerator(config)
    ),
    transport: piiValidatorApi.createPiiValidatorTransport({
      baseUrl: config.piiValidatorUrl,
    }),
  })
);

startServer(await createApp(service), config);
