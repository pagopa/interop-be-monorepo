import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, afterEach, beforeAll, inject } from "vitest";

const readModelConfig = inject("readModelSQLConfig");
if (readModelConfig === undefined) {
  throw new Error("Readmodel SQL config not provided by the global setup");
}
const contactConfig = inject("contactDataDbConfig");
const eventStoreConfig = inject("eventStoreConfig");
if (eventStoreConfig === undefined) {
  throw new Error("Event store config not provided by the global setup");
}

export const eventStoreSchema = eventStoreConfig.eventStoreDbSchema;
export const eventStoreV3Schema = "tenant_v3";

export const legacySchema = readModelConfig.readModelSQLDbSchemaTenant;
export const v3Schema = readModelConfig.readModelSQLDbSchemaTenantV3;
export const contactSchema = contactConfig.contactDataDBSchema;

export const readModelPool = new pg.Pool({
  host: readModelConfig.readModelSQLDbHost,
  port: readModelConfig.readModelSQLDbPort,
  database: readModelConfig.readModelSQLDbName,
  user: readModelConfig.readModelSQLDbUsername,
  password: readModelConfig.readModelSQLDbPassword,
});

export const contactPool = new pg.Pool({
  host: contactConfig.contactDataDBHost,
  port: contactConfig.contactDataDBPort,
  database: contactConfig.contactDataDBName,
  user: contactConfig.contactDataDBUsername,
  password: contactConfig.contactDataDBPassword,
});

export const eventStorePool = new pg.Pool({
  host: eventStoreConfig.eventStoreDbHost,
  port: eventStoreConfig.eventStoreDbPort,
  database: eventStoreConfig.eventStoreDbName,
  user: eventStoreConfig.eventStoreDbUsername,
  password: decodeURIComponent(eventStoreConfig.eventStoreDbPassword),
});

/** Creates tenant_v3.events with the DDL used by the converter. */
async function createV3EventStore(): Promise<void> {
  await eventStorePool.query(
    await readFile(
      "../tenant-events-v3-converter/sql/tenant_v3_events.sql",
      "utf-8"
    )
  );
}

/**
 * Creates the V3 schema from the legacy tenant DDL, without tenant_mail:
 * the real V3 tables do not exist yet (see the README).
 */
async function createV3Schema(): Promise<void> {
  const ddl = (
    await readFile("../../docker/readmodel-db/tenant.sql", "utf-8")
  ).replace(/\breadmodel_tenant\b/g, v3Schema);
  await readModelPool.query(ddl);
  await readModelPool.query(`DROP TABLE ${v3Schema}.tenant_mail`);
}

beforeAll(async () => {
  await createV3Schema();
  await createV3EventStore();
});

afterEach(async () => {
  // The child tables are deleted on cascade.
  await readModelPool.query(`DELETE FROM ${legacySchema}.tenant`);
  await readModelPool.query(`DELETE FROM ${v3Schema}.tenant`);
  await contactPool.query(`DELETE FROM ${contactSchema}.contact`);
  await eventStorePool.query(`DELETE FROM ${eventStoreSchema}.events`);
  await eventStorePool.query(`DELETE FROM ${eventStoreV3Schema}.events`);
});

afterAll(async () => {
  await readModelPool.end();
  await contactPool.end();
  await eventStorePool.end();
});

type TenantFixture = {
  id: string;
  version?: number;
  selfcareId?: string | null;
  contactId?: string | null;
  onboardedAt?: Date | null;
};

export async function insertTenant(
  schema: string,
  {
    id,
    version = 1,
    selfcareId = null,
    contactId = null,
    onboardedAt = null,
  }: TenantFixture
): Promise<void> {
  await readModelPool.query(
    `INSERT INTO ${schema}.tenant
       (id, metadata_version, selfcare_id, external_id_origin, external_id_value,
        created_at, name, contact_id, onboarded_at)
     VALUES ($1::uuid, $2, $3, 'IPA', $1::uuid::text, '2025-01-01T00:00:00Z', 'Tenant', $4, $5)`,
    [id, version, selfcareId, contactId, onboardedAt]
  );
}

export async function insertLegacyMail(
  tenantId: string,
  kind: "CONTACT_EMAIL" | "DIGITAL_ADDRESS",
  address: string,
  createdAt: Date,
  version = 1
): Promise<void> {
  await readModelPool.query(
    `INSERT INTO ${legacySchema}.tenant_mail
       (id, tenant_id, metadata_version, kind, address, created_at)
     VALUES (md5($3), $1, $2, $4, $3, $5)`,
    [tenantId, version, address, kind, createdAt]
  );
}

export async function insertCertifiedAttribute(
  schema: string,
  tenantId: string,
  attributeId: string,
  version = 1
): Promise<void> {
  await readModelPool.query(
    `INSERT INTO ${schema}.tenant_certified_attribute
       (attribute_id, tenant_id, metadata_version, assignment_timestamp)
     VALUES ($1, $2, $3, '2025-01-01T00:00:00Z')`,
    [attributeId, tenantId, version]
  );
}

export async function insertContact(id: string, email: string): Promise<void> {
  await contactPool.query(
    `INSERT INTO ${contactSchema}.contact (id, email, created_at)
     VALUES ($1, $2, now())`,
    [id, email]
  );
}

type EventFixture = {
  sequenceNum: number;
  streamId: string;
  version: number;
  type?: string;
  eventVersion?: number;
  correlationId?: string | null;
  logDate?: Date;
};

export async function insertEvent(
  schema: string,
  {
    sequenceNum,
    streamId,
    version,
    type = "TenantCreated",
    eventVersion = 2,
    correlationId = null,
    logDate = new Date("2025-01-01T00:00:00.123456Z"),
  }: EventFixture
): Promise<void> {
  await eventStorePool.query(
    `INSERT INTO ${schema}.events
       (sequence_num, stream_id, version, correlation_id, type, event_version, data, log_date)
     VALUES ($1, $2::uuid, $3, $4, $5, $6, '\\x00'::bytea, $7)`,
    [sequenceNum, streamId, version, correlationId, type, eventVersion, logDate]
  );
}
