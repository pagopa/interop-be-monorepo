import { ContactDataDBConfig, EventStoreConfig } from "pagopa-interop-commons";
import { z } from "zod";

const identifier = z.string().regex(/^[a-z_][a-z0-9_]*$/);

export const TenantEventsV3ConverterConfig = EventStoreConfig.and(
  ContactDataDBConfig
).and(
  z
    .object({
      // EVENTSTORE_DB_SCHEMA is the source schema (tenant.events).
      TARGET_EVENTSTORE_DB_SCHEMA: identifier.default("tenant_v3"),
      MIGRATION_PAGE_SIZE: z.coerce
        .number()
        .int()
        .positive()
        .max(5000)
        .default(1000),
    })
    .transform((c) => ({
      targetEventStoreDbSchema: c.TARGET_EVENTSTORE_DB_SCHEMA,
      migrationPageSize: c.MIGRATION_PAGE_SIZE,
    }))
);
export type TenantEventsV3ConverterConfig = z.infer<
  typeof TenantEventsV3ConverterConfig
>;

export const config: TenantEventsV3ConverterConfig =
  TenantEventsV3ConverterConfig.parse(process.env);
