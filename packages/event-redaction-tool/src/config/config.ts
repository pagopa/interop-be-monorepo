import { z } from "zod";

export const EventStoreConnectionConfig = z
  .object({
    EVENTSTORE_DB_HOST: z.string(),
    EVENTSTORE_DB_NAME: z.string(),
    EVENTSTORE_DB_USERNAME: z.string(),
    EVENTSTORE_DB_PASSWORD: z.string(),
    EVENTSTORE_DB_PORT: z.coerce.number().min(1001),
    EVENTSTORE_DB_USE_SSL: z
      .enum(["true", "false"])
      .transform((value) => value === "true"),
  })
  .transform((c) => ({
    eventStoreDbHost: c.EVENTSTORE_DB_HOST,
    eventStoreDbName: c.EVENTSTORE_DB_NAME,
    eventStoreDbUsername: c.EVENTSTORE_DB_USERNAME,
    eventStoreDbPassword: c.EVENTSTORE_DB_PASSWORD,
    eventStoreDbPort: c.EVENTSTORE_DB_PORT,
    eventStoreDbUseSSL: c.EVENTSTORE_DB_USE_SSL,
  }));
export type EventStoreConnectionConfig = z.infer<
  typeof EventStoreConnectionConfig
>;

/**
 * The event stores in scope, all hosted by the same database. Tenant and
 * notification-config are out of scope (ANALISI-006, "Fuori perimetro").
 */
export const EventStoreSchemasConfig = z
  .object({
    EVENTSTORE_DB_SCHEMA_CATALOG: z.string(),
    EVENTSTORE_DB_SCHEMA_AGREEMENT: z.string(),
    EVENTSTORE_DB_SCHEMA_PURPOSE: z.string(),
    EVENTSTORE_DB_SCHEMA_ATTRIBUTE: z.string(),
    EVENTSTORE_DB_SCHEMA_AUTHORIZATION: z.string(),
    EVENTSTORE_DB_SCHEMA_DELEGATION: z.string(),
    EVENTSTORE_DB_SCHEMA_ESERVICE_TEMPLATE: z.string(),
    EVENTSTORE_DB_SCHEMA_PURPOSE_TEMPLATE: z.string(),
  })
  .transform((c) => ({
    eservice: c.EVENTSTORE_DB_SCHEMA_CATALOG,
    agreement: c.EVENTSTORE_DB_SCHEMA_AGREEMENT,
    purpose: c.EVENTSTORE_DB_SCHEMA_PURPOSE,
    attribute: c.EVENTSTORE_DB_SCHEMA_ATTRIBUTE,
    authorization: c.EVENTSTORE_DB_SCHEMA_AUTHORIZATION,
    delegation: c.EVENTSTORE_DB_SCHEMA_DELEGATION,
    eserviceTemplate: c.EVENTSTORE_DB_SCHEMA_ESERVICE_TEMPLATE,
    purposeTemplate: c.EVENTSTORE_DB_SCHEMA_PURPOSE_TEMPLATE,
  }));
export type EventStoreSchemasConfig = z.infer<typeof EventStoreSchemasConfig>;

export const RemediationMode = z.enum(["dry-run", "apply"]);
export type RemediationMode = z.infer<typeof RemediationMode>;

const RemediationJobConfig = z
  .object({
    // Path of the JSON input, mounted from a Kubernetes Secret.
    REMEDIATION_INPUT_PATH: z.string().min(1),
    // Without an explicit "apply" the job only scans and simulates.
    REMEDIATION_MODE: RemediationMode.default("dry-run"),
    REMEDIATION_MAX_ATTEMPTS_PER_STREAM: z.coerce
      .number()
      .int()
      .positive()
      .max(100)
      .default(5),
    REMEDIATION_SCAN_PAGE_SIZE: z.coerce
      .number()
      .int()
      .positive()
      .max(5000)
      .default(200),
  })
  .transform((c) => ({
    remediationInputPath: c.REMEDIATION_INPUT_PATH,
    remediationMode: c.REMEDIATION_MODE,
    maxAttemptsPerStream: c.REMEDIATION_MAX_ATTEMPTS_PER_STREAM,
    scanPageSize: c.REMEDIATION_SCAN_PAGE_SIZE,
  }));

export const EventRedactionToolConfig = EventStoreConnectionConfig.and(
  RemediationJobConfig
).and(
  EventStoreSchemasConfig.transform((eventStoreSchemas) => ({
    eventStoreSchemas,
  }))
);
export type EventRedactionToolConfig = z.infer<typeof EventRedactionToolConfig>;
