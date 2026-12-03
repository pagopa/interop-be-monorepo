import { initFileManager, logger, startServer } from "pagopa-interop-commons";
import { serviceName } from "pagopa-interop-models";

import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { detectionServiceBuilder } from "./services/detectionService.js";
import { createPiiSuspectsStore } from "./services/piiSuspectsStore.js";

const service = detectionServiceBuilder();
const piiSuspectsStore = createPiiSuspectsStore(
  config.PII_DETECTIONS_S3_BUCKET,
  config.PII_DETECTIONS_S3_PATH,
  initFileManager({ ...config, logLevel: "info" }),
  logger({ serviceName: serviceName.PII_VALIDATOR })
);
const app = await createApp(service, piiSuspectsStore);

startServer(app, config);
