import pg from "pg";

import {
  LegacyContactEmail,
  ReadModelRow,
  TenantSelfcare,
  V3TenantContact,
} from "./readModelCheckService.js";

const CONTACT_LOOKUP_CHUNK_SIZE = 1000;

function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error("Invalid SQL identifier");
  }
  return `"${identifier}"`;
}

export async function tableExists(
  client: pg.PoolClient,
  schema: string,
  table: string
): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [`${quoteIdentifier(schema)}.${quoteIdentifier(table)}`]
  );
  return rows[0]?.exists ?? false;
}

export async function readTable(
  client: pg.PoolClient,
  schema: string,
  table: string
): Promise<ReadModelRow[]> {
  const { rows } = await client.query(
    `SELECT * FROM ${quoteIdentifier(schema)}.${quoteIdentifier(table)}`
  );
  return rows as ReadModelRow[];
}

export async function readLegacyContactEmails(
  client: pg.PoolClient,
  schema: string
): Promise<LegacyContactEmail[]> {
  const { rows } = await client.query<{
    tenant_id: string;
    address: string;
    created_at: Date;
  }>(
    `SELECT tenant_id::text, address, created_at
     FROM ${quoteIdentifier(schema)}.${quoteIdentifier("tenant_mail")}
     WHERE kind = 'CONTACT_EMAIL'`
  );
  return rows.map((row) => ({
    tenantId: row.tenant_id,
    address: row.address,
    createdAt: row.created_at,
  }));
}

export async function readV3TenantActiveContacts(
  client: pg.PoolClient,
  schema: string
): Promise<Array<V3TenantContact & TenantSelfcare>> {
  const { rows } = await client.query<{
    id: string;
    contact_id: string | null;
    selfcare_id: string | null;
  }>(
    `SELECT id::text, contact_id::text, selfcare_id
     FROM ${quoteIdentifier(schema)}.${quoteIdentifier("tenant")}`
  );
  return rows.map((row) => ({
    tenantId: row.id,
    contactId: row.contact_id,
    selfcareId: row.selfcare_id,
  }));
}

/** Returns contact id -> address for the contacts that exist. */
export async function readContactEmails(
  client: pg.PoolClient,
  contactSchema: string,
  contactIds: readonly string[]
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (let i = 0; i < contactIds.length; i += CONTACT_LOOKUP_CHUNK_SIZE) {
    const chunk = contactIds.slice(i, i + CONTACT_LOOKUP_CHUNK_SIZE);
    const { rows } = await client.query<{ id: string; email: string }>(
      `SELECT id::text, email
       FROM ${quoteIdentifier(contactSchema)}.${quoteIdentifier("contact")}
       WHERE id = ANY($1::uuid[])`,
      [chunk]
    );
    rows.forEach(({ id, email }) => result.set(id, email));
  }
  return result;
}
