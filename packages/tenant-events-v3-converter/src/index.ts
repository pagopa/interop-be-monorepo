import { randomUUID } from "crypto";
import { runConsumer } from "kafka-iam-auth";
import { EachMessagePayload } from "kafkajs";
import { logger } from "pagopa-interop-commons";
import {
  connectContactDB,
  insertContact,
} from "pagopa-interop-contact-data-db-models";
import {
  ContactId,
  CorrelationId,
  generateId,
  unsafeBrandId,
} from "pagopa-interop-models";
import pg from "pg";

import { config } from "./config/config.js";
import { converterConsumerBuilder } from "./consumer/converterConsumer.js";
import {
  dryRunEventStore,
  eventStoreBuilder,
} from "./eventStore/eventStore.js";

const serviceName = "tenant-events-v3-converter";
const genericLogger = logger({ serviceName });

const pool = new pg.Pool({
  host: config.eventStoreDbHost,
  database: config.eventStoreDbName,
  user: config.eventStoreDbUsername,
  password: decodeURIComponent(config.eventStoreDbPassword),
  port: config.eventStoreDbPort,
  ssl: config.eventStoreDbUseSSL ? { rejectUnauthorized: false } : undefined,
});
const persistentEventStore = eventStoreBuilder(
  pool,
  `${config.eventStoreDbSchema}.events`,
  `${config.targetEventStoreDbSchema}.events`
);
// In dry run the V3 are written only in memory.
const eventStore = config.dryRun
  ? dryRunEventStore(persistentEventStore)
  : persistentEventStore;

// In dry run the contacts get an id but are not persisted.
const contactDB = config.dryRun ? undefined : connectContactDB(config);
const createContact = async (email: string): Promise<ContactId> => {
  const id = unsafeBrandId<ContactId>(randomUUID());
  if (contactDB) {
    await insertContact(contactDB, id, email);
  }
  return id;
};

const converter = converterConsumerBuilder({
  eventStore,
  createContact,
  dryRun: config.dryRun,
  loggerFor: (source) =>
    source
      ? logger({
          serviceName,
          eventType: source.type,
          eventVersion: source.eventVersion,
          streamId: source.streamId,
          streamVersion: source.version,
          correlationId: source.correlationId
            ? unsafeBrandId<CorrelationId>(source.correlationId)
            : generateId<CorrelationId>(),
        })
      : genericLogger,
});

// eslint-disable-next-line functional/no-let
let messages = 0;

async function processMessage({ message }: EachMessagePayload): Promise<void> {
  await converter.processMessage(message);
  messages++;
  if (messages % config.statsLogInterval === 0) {
    genericLogger.info(
      `${config.dryRun ? "[dry-run] " : ""}Conversion stats: ${JSON.stringify(
        converter.stats
      )}`
    );
  }
}

if (config.dryRun) {
  genericLogger.warn(
    "Dry run: no V3 event or contact will be written, but the offsets of the consumer group are committed"
  );
}

await runConsumer(config, [config.tenantTopic], processMessage, serviceName);
