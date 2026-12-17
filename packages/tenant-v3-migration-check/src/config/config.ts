import {
  ContactDataDBConfig,
  EventStoreConfig,
  LoggerConfig,
  ReadModelSQLDbConfig,
} from "pagopa-interop-commons";
import { z } from "zod";

// The legacy and V3 tenant schemas come from the shared ReadModelSQLDbConfig
// (READMODEL_SQL_DB_SCHEMA_TENANT and READMODEL_SQL_DB_SCHEMA_TENANT_V3),
// like the other readmodel checkers.
const identifier = z.string().regex(/^[a-z_][a-z0-9_]*$/);

// EVENTSTORE_DB_SCHEMA is the source schema (tenant.events), like in the
// converter; TARGET_EVENTSTORE_DB_SCHEMA holds the V3 events (tenant_v3.events).
const TenantV3MigrationCheckConfig = LoggerConfig.and(ReadModelSQLDbConfig)
  .and(ContactDataDBConfig)
  .and(EventStoreConfig)
  .and(
    z
      .object({
        TARGET_EVENTSTORE_DB_SCHEMA: identifier.default("tenant_v3"),
        // Reports a tenant_mail table in the V3 schema. Off by default.
        CHECK_TENANT_MAIL_IN_V3_SCHEMA: z
          .enum(["true", "false"])
          .default("false")
          .transform((value) => value === "true"),
      })
      .transform((c) => ({
        targetEventStoreDbSchema: c.TARGET_EVENTSTORE_DB_SCHEMA,
        checkTenantMailInV3Schema: c.CHECK_TENANT_MAIL_IN_V3_SCHEMA,
      }))
  );

type TenantV3MigrationCheckConfig = z.infer<
  typeof TenantV3MigrationCheckConfig
>;

export const config: TenantV3MigrationCheckConfig =
  TenantV3MigrationCheckConfig.parse(process.env);
