import {
  ContactDataDBConfig,
  EventStoreConfig,
  KafkaConsumerConfig,
  TenantTopicConfig,
} from "pagopa-interop-commons";
import { z } from "zod";

const identifier = z.string().regex(/^[a-z_][a-z0-9_]*$/);

// EVENTSTORE_DB_SCHEMA is the source schema (tenant.events), read to rebuild
// the stream states; TARGET_EVENTSTORE_DB_SCHEMA holds the V3 events.
const TenantEventsV3ConverterConfig = EventStoreConfig.and(ContactDataDBConfig)
  .and(KafkaConsumerConfig)
  .and(TenantTopicConfig)
  .and(
    z
      .object({
        TARGET_EVENTSTORE_DB_SCHEMA: identifier.default("tenant_v3"),
        // Converts and verifies without writing V3 events or contacts. Use a
        // dedicated KAFKA_GROUP_ID: the offsets are committed anyway.
        DRY_RUN: z
          .enum(["true", "false"])
          .default("false")
          .transform((value) => value === "true"),
        STATS_LOG_INTERVAL: z.coerce.number().int().positive().default(1000),
      })
      .transform((c) => ({
        targetEventStoreDbSchema: c.TARGET_EVENTSTORE_DB_SCHEMA,
        dryRun: c.DRY_RUN,
        statsLogInterval: c.STATS_LOG_INTERVAL,
      }))
  );
type TenantEventsV3ConverterConfig = z.infer<
  typeof TenantEventsV3ConverterConfig
>;

export const config: TenantEventsV3ConverterConfig =
  TenantEventsV3ConverterConfig.parse(process.env);
