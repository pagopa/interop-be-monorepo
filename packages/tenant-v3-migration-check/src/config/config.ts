import {
  ContactDataDBConfig,
  LoggerConfig,
  ReadModelSQLDbConfig,
} from "pagopa-interop-commons";
import { z } from "zod";

const Config = ReadModelSQLDbConfig.and(ContactDataDBConfig)
  .and(LoggerConfig)
  .and(
    z.object({
      TENANT_V3_READMODEL_SQL_DB_SCHEMA: z
        .string()
        .default("readmodel_tenant_v3"),
    })
  );

export type TenantV3MigrationCheckConfig = z.infer<typeof Config>;

export const config: TenantV3MigrationCheckConfig = Config.parse(process.env);
