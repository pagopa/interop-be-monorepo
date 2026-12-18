import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { runMigrationCheck } from "../src/services/migrationCheck.js";
import {
  contactCheck,
  otherCheck,
} from "../src/services/readModelCheckService.js";
import {
  contactPool,
  contactSchema,
  eventStorePool,
  eventStoreSchema,
  eventStoreV3Schema,
  insertCertifiedAttribute,
  insertContact,
  insertEvent,
  insertLegacyMail,
  insertTenant,
  legacySchema,
  readModelPool,
  v3Schema,
} from "./utils.js";

const defaultSchemas = {
  legacySchema,
  v3Schema,
  contactSchema,
  eventStoreSchema,
  eventStoreV3Schema,
};

const run = async (
  schemas: Parameters<typeof runMigrationCheck>[3] = defaultSchemas
) => {
  const readModelClient = await readModelPool.connect();
  const contactClient = await contactPool.connect();
  const eventStoreClient = await eventStorePool.connect();
  try {
    return await runMigrationCheck(
      readModelClient,
      contactClient,
      eventStoreClient,
      schemas
    );
  } finally {
    readModelClient.release();
    contactClient.release();
    eventStoreClient.release();
  }
};

/**
 * The readmodel fixtures of most tests have no event store counterpart: this
 * keeps only the readmodel and contact checks.
 */
const runReadModelChecks = async () =>
  (await run()).filter(
    ({ check }) =>
      !check.startsWith("events:") && !check.startsWith("final_version:")
  );

describe("runMigrationCheck", () => {
  it("finds no differences when legacy and V3 are aligned", async () => {
    const tenantId = randomUUID();
    const contactId = randomUUID();
    const attributeId = randomUUID();
    await insertContact(contactId, "current@example.it");
    await insertTenant(legacySchema, { id: tenantId });
    await insertLegacyMail(
      tenantId,
      "CONTACT_EMAIL",
      "old@example.it",
      new Date("2024-01-01")
    );
    await insertLegacyMail(
      tenantId,
      "CONTACT_EMAIL",
      "current@example.it",
      new Date("2025-01-01")
    );
    await insertLegacyMail(
      tenantId,
      "DIGITAL_ADDRESS",
      "pec@example.it",
      new Date("2026-01-01")
    );
    await insertCertifiedAttribute(legacySchema, tenantId, attributeId);
    // V3 stores the epoch where the legacy readmodel has a NULL onboarded_at
    await insertTenant(v3Schema, {
      id: tenantId,
      contactId,
      onboardedAt: new Date(0),
    });
    await insertCertifiedAttribute(v3Schema, tenantId, attributeId);
    // the stream ends at version 1: the readmodels (version 1) are up to date
    for (const version of [0, 1]) {
      await insertEvent(eventStoreSchema, {
        sequenceNum: 10 + version,
        streamId: tenantId,
        version,
        eventVersion: 2,
      });
      await insertEvent(eventStoreV3Schema, {
        sequenceNum: 10 + version,
        streamId: tenantId,
        version,
        eventVersion: 3,
      });
    }

    expect(await run()).toEqual([]);
  });

  it("fails with the list of missing V3 tables", async () => {
    await expect(
      run({ ...defaultSchemas, v3Schema: "readmodel_tenant_not_there" })
    ).rejects.toThrow("Tables missing in schema readmodel_tenant_not_there");
  });

  it("reports missing, unexpected and changed rows by identifier", async () => {
    const missing = randomUUID();
    const unexpected = randomUUID();
    const changed = randomUUID();
    await insertTenant(legacySchema, { id: missing });
    await insertTenant(legacySchema, { id: changed, version: 1 });
    await insertTenant(v3Schema, { id: unexpected });
    await insertTenant(v3Schema, { id: changed, version: 2 });

    const differences = await runReadModelChecks();

    expect(differences).toEqual(
      expect.arrayContaining([
        { check: "tenant:missing_in_v3", key: missing },
        { check: "tenant:unexpected_in_v3", key: unexpected },
        {
          check: "tenant:changed",
          key: changed,
          columns: ["metadata_version"],
        },
      ])
    );
    expect(differences).toHaveLength(3);
  });

  it("reports a child row missing in V3", async () => {
    const tenantId = randomUUID();
    const attributeId = randomUUID();
    await insertTenant(legacySchema, { id: tenantId });
    await insertCertifiedAttribute(legacySchema, tenantId, attributeId);
    await insertTenant(v3Schema, { id: tenantId });

    expect(await runReadModelChecks()).toEqual([
      {
        check: "tenant_certified_attribute:missing_in_v3",
        key: `${tenantId}/${attributeId}`,
      },
    ]);
  });

  it("reports contact problems without exposing the addresses", async () => {
    const mismatch = randomUUID();
    const notFound = randomUUID();
    const missingRef = randomUUID();
    const unexpected = randomUUID();
    const contactA = randomUUID();
    const contactB = randomUUID();
    const contactC = randomUUID();
    await insertContact(contactA, "someone-else@example.it");
    await insertContact(contactC, "unexpected@example.it");
    for (const id of [mismatch, notFound, missingRef, unexpected]) {
      await insertTenant(legacySchema, { id });
    }
    for (const id of [mismatch, notFound, missingRef]) {
      await insertLegacyMail(
        id,
        "CONTACT_EMAIL",
        `${id}@example.it`,
        new Date("2025-01-01")
      );
    }
    await insertTenant(v3Schema, { id: mismatch, contactId: contactA });
    await insertTenant(v3Schema, { id: notFound, contactId: contactB });
    await insertTenant(v3Schema, { id: missingRef });
    await insertTenant(v3Schema, { id: unexpected, contactId: contactC });

    const differences = await runReadModelChecks();

    expect(differences).toEqual(
      expect.arrayContaining([
        { check: contactCheck.emailMismatch, key: `${mismatch}/${contactA}` },
        { check: contactCheck.contactNotFound, key: `${notFound}/${contactB}` },
        { check: contactCheck.missingContactId, key: missingRef },
        {
          check: contactCheck.unexpectedContactId,
          key: `${unexpected}/${contactC}`,
        },
      ])
    );
    expect(differences).toHaveLength(4);
    expect(JSON.stringify(differences)).not.toContain("@");
  });

  it("reports a selfcareId shared by several V3 tenants", async () => {
    const [a, b] = [randomUUID(), randomUUID()].sort();
    for (const id of [a, b]) {
      await insertTenant(legacySchema, { id, selfcareId: "selfcare-1" });
      await insertTenant(v3Schema, { id, selfcareId: "selfcare-1" });
    }

    expect(await runReadModelChecks()).toEqual([
      {
        check: otherCheck.duplicatedSelfcareId,
        key: `selfcare-1: ${a},${b}`,
      },
    ]);
  });

  it("reports a tenant_mail table in the V3 schema only when enabled", async () => {
    await readModelPool.query(
      `CREATE TABLE ${v3Schema}.tenant_mail (id integer)`
    );
    try {
      expect(await runReadModelChecks()).toEqual([]);
      const differences = await run({
        ...defaultSchemas,
        checkTenantMailInV3Schema: true,
      });
      expect(
        differences.filter(
          ({ check }) => check === otherCheck.tenantMailInV3Schema
        )
      ).toEqual([{ check: otherCheck.tenantMailInV3Schema, key: v3Schema }]);
    } finally {
      await readModelPool.query(`DROP TABLE ${v3Schema}.tenant_mail`);
    }
  });

  it("leaves the connection usable (snapshot is rolled back)", async () => {
    const client = await readModelPool.connect();
    const contactClient = await contactPool.connect();
    const eventStoreClient = await eventStorePool.connect();
    try {
      await run();
      await runMigrationCheck(
        client,
        contactClient,
        eventStoreClient,
        defaultSchemas
      );
      const { rows } = await client.query<{ in_tx: boolean }>(
        "SELECT txid_current_if_assigned() IS NOT NULL AS in_tx"
      );
      expect(rows[0].in_tx).toBe(false);
      await client.query("BEGIN");
      await client.query("ROLLBACK");
    } finally {
      client.release();
      contactClient.release();
      eventStoreClient.release();
    }
  });

  describe("event stores", () => {
    const stream = randomUUID();

    it("reports events missing, unexpected and changed in V3", async () => {
      const [missing, unexpected, changed] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];
      await insertEvent(eventStoreSchema, {
        sequenceNum: 1,
        streamId: missing,
        version: 0,
      });
      await insertEvent(eventStoreV3Schema, {
        sequenceNum: 2,
        streamId: unexpected,
        version: 0,
      });
      await insertEvent(eventStoreSchema, {
        sequenceNum: 3,
        streamId: changed,
        version: 0,
        correlationId: "c1",
      });
      await insertEvent(eventStoreV3Schema, {
        sequenceNum: 4,
        streamId: changed,
        version: 0,
        correlationId: "c2",
        logDate: new Date("2025-02-02T00:00:00Z"),
      });

      const differences = (await run()).filter(({ check }) =>
        check.startsWith("events:")
      );

      expect(differences).toHaveLength(3);
      expect(differences).toEqual(
        expect.arrayContaining([
          { check: "events:missing_in_v3", key: `${missing}/0` },
          { check: "events:unexpected_in_v3", key: `${unexpected}/0` },
          {
            check: "events:changed",
            key: `${changed}/0`,
            columns: ["sequence_num", "correlation_id", "log_date"],
          },
        ])
      );
    });

    const finalVersionDifferences = async () =>
      (await run()).filter(({ check }) => check.startsWith("final_version:"));

    it("reports a projection behind the final version of the stream", async () => {
      for (const version of [0, 1, 2]) {
        await insertEvent(eventStoreSchema, {
          sequenceNum: version + 1,
          streamId: stream,
          version,
        });
      }
      await insertTenant(legacySchema, { id: stream, version: 2 });
      await insertTenant(v3Schema, { id: stream, version: 1 });

      expect(await finalVersionDifferences()).toEqual([
        {
          check: "final_version:readmodel_v3:version_mismatch",
          key: `${stream} expected=2 found=1`,
        },
      ]);
    });

    it("expects no tenant when the stream ends with a deletion", async () => {
      await insertEvent(eventStoreSchema, {
        sequenceNum: 1,
        streamId: stream,
        version: 0,
      });
      await insertEvent(eventStoreSchema, {
        sequenceNum: 2,
        streamId: stream,
        version: 1,
        type: "MaintenanceTenantDeleted",
      });
      await insertTenant(legacySchema, { id: stream, version: 1 });

      expect(await finalVersionDifferences()).toEqual([
        {
          check: "final_version:readmodel_legacy:unexpected_row",
          key: stream,
        },
      ]);
    });

    it("expects a tenant when a V1 deleted stream is recreated", async () => {
      await insertEvent(eventStoreSchema, {
        sequenceNum: 1,
        streamId: stream,
        version: 0,
      });
      await insertEvent(eventStoreSchema, {
        sequenceNum: 2,
        streamId: stream,
        version: 1,
        type: "TenantDeleted",
        eventVersion: 1,
      });
      await insertEvent(eventStoreSchema, {
        sequenceNum: 3,
        streamId: stream,
        version: 2,
        type: "TenantCreated",
        eventVersion: 1,
      });

      expect(await finalVersionDifferences()).toEqual([
        { check: "final_version:readmodel_legacy:missing_row", key: stream },
        { check: "final_version:readmodel_v3:missing_row", key: stream },
      ]);
    });

    it("fails with the list of missing event tables", async () => {
      await expect(
        run({ ...defaultSchemas, eventStoreV3Schema: "tenant_v3_not_there" })
      ).rejects.toThrow("Event tables missing: tenant_v3_not_there.events");
    });
  });
});
