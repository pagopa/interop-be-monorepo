import { startServer } from "pagopa-interop-commons";

import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { detectionServiceBuilder } from "./services/detectionService.js";

const service = detectionServiceBuilder();
const app = await createApp(service);

startServer(app, config);
