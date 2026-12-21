import pg from "pg";

import { EventStoreConnectionConfig } from "./config/config.js";

export const eventStorePool = (config: EventStoreConnectionConfig): pg.Pool =>
  new pg.Pool({
    host: config.eventStoreDbHost,
    database: config.eventStoreDbName,
    user: config.eventStoreDbUsername,
    password: config.eventStoreDbPassword,
    port: config.eventStoreDbPort,
    ssl: config.eventStoreDbUseSSL ? { rejectUnauthorized: false } : undefined,
  });
