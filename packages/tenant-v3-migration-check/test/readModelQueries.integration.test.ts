import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  readContactEmails,
  readLegacyContactEmails,
  readTable,
  readV3TenantActiveContacts,
  tableExists,
} from "../src/services/readModelQueries.js";
import {
  contactPool,
  contactSchema,
  insertContact,
  insertLegacyMail,
  insertTenant,
  legacySchema,
  readModelPool,
  v3Schema,
} from "./utils.js";

describe("readModelQueries", () => {
  it("tableExists tells existing tables from missing ones", async () => {
    const client = await readModelPool.connect();
    try {
      expect(await tableExists(client, legacySchema, "tenant_mail")).toBe(true);
      expect(await tableExists(client, v3Schema, "tenant_mail")).toBe(false);
      expect(await tableExists(client, "no_such_schema", "tenant")).toBe(false);
    } finally {
      client.release();
    }
  });

  it("readTable returns the rows of the table", async () => {
    const id = randomUUID();
    await insertTenant(legacySchema, { id });
    const client = await readModelPool.connect();
    try {
      const rows = await readTable(client, legacySchema, "tenant");
      expect(rows.map((row) => row.id)).toEqual([id]);
    } finally {
      client.release();
    }
  });

  it("readLegacyContactEmails only returns CONTACT_EMAIL mails", async () => {
    const id = randomUUID();
    await insertTenant(legacySchema, { id });
    await insertLegacyMail(id, "CONTACT_EMAIL", "c@example.it", new Date(1000));
    await insertLegacyMail(
      id,
      "DIGITAL_ADDRESS",
      "p@example.it",
      new Date(2000)
    );
    const client = await readModelPool.connect();
    try {
      expect(await readLegacyContactEmails(client, legacySchema)).toEqual([
        { tenantId: id, address: "c@example.it", createdAt: new Date(1000) },
      ]);
    } finally {
      client.release();
    }
  });

  it("readV3TenantActiveContacts returns contact and selfcare references", async () => {
    const id = randomUUID();
    const contactId = randomUUID();
    await insertTenant(v3Schema, { id, contactId, selfcareId: "s1" });
    const client = await readModelPool.connect();
    try {
      expect(await readV3TenantActiveContacts(client, v3Schema)).toEqual([
        { tenantId: id, contactId, selfcareId: "s1" },
      ]);
    } finally {
      client.release();
    }
  });

  it("readContactEmails handles more ids than one chunk", async () => {
    await contactPool.query(
      `INSERT INTO ${contactSchema}.contact (id, email, created_at)
       SELECT gen_random_uuid(), 'bulk-' || g || '@example.it', now()
       FROM generate_series(1, 2500) AS g`
    );
    const known = randomUUID();
    await insertContact(known, "known@example.it");
    const { rows } = await contactPool.query<{ id: string }>(
      `SELECT id::text FROM ${contactSchema}.contact`
    );
    const ids = [...rows.map(({ id }) => id), randomUUID()];

    const client = await contactPool.connect();
    try {
      const result = await readContactEmails(client, contactSchema, ids);
      expect(result.size).toBe(2501);
      expect(result.get(known)).toBe("known@example.it");
    } finally {
      client.release();
    }
  });
});
