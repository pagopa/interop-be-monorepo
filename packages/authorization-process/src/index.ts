import {
  piiValidatorApi,
  selfcareV2InstitutionClientBuilder,
} from "pagopa-interop-api-clients";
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
  clientJWKKeyReadModelServiceBuilder,
  clientReadModelServiceBuilder,
  delegationReadModelServiceBuilder,
  makeDrizzleConnection,
  producerJWKKeyReadModelServiceBuilder,
  producerKeychainReadModelServiceBuilder,
  purposeReadModelServiceBuilder,
  tenantReadModelServiceBuilder,
} from "pagopa-interop-readmodel";

import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { authorizationServiceBuilder } from "./services/authorizationService.js";
import { readModelServiceBuilderSQL } from "./services/readModelServiceSQL.js";

const readModelDB = makeDrizzleConnection(config);
const clientReadModelServiceSQL = clientReadModelServiceBuilder(readModelDB);
const catalogReadModelServiceSQL = catalogReadModelServiceBuilder(readModelDB);
const purposeReadModelServiceSQL = purposeReadModelServiceBuilder(readModelDB);
const agreementReadModelServiceSQL =
  agreementReadModelServiceBuilder(readModelDB);
const producerKeychainReadModelServiceSQL =
  producerKeychainReadModelServiceBuilder(readModelDB);
const delegationReadModelServiceSQL =
  delegationReadModelServiceBuilder(readModelDB);
const clientJWKKeyReadModelServiceSQL =
  clientJWKKeyReadModelServiceBuilder(readModelDB);
const producerJWKKeyReadModelServiceSQL =
  producerJWKKeyReadModelServiceBuilder(readModelDB);
const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(readModelDB);

const readModelServiceSQL = readModelServiceBuilderSQL({
  readModelDB,
  clientReadModelServiceSQL,
  catalogReadModelServiceSQL,
  purposeReadModelServiceSQL,
  agreementReadModelServiceSQL,
  producerKeychainReadModelServiceSQL,
  delegationReadModelServiceSQL,
  clientJWKKeyReadModelServiceSQL,
  producerJWKKeyReadModelServiceSQL,
  tenantReadModelServiceSQL,
});

const authorizationService = authorizationServiceBuilder(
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
  selfcareV2InstitutionClientBuilder(config),
  createPersonalDataPrevention({
    interopToken: new RefreshableInteropToken(
      new InteropTokenGenerator(config)
    ),
    transport: piiValidatorApi.createPiiValidatorTransport({
      baseUrl: config.piiValidatorUrl,
    }),
  })
);

startServer(await createApp(authorizationService), config);
