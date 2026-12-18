import { describe, expect, it } from "vitest";

import {
  TableCheck,
  checkContacts,
  checkFinalVersions,
  diffRows,
  epochAsNull,
  findDuplicatedSelfcareIds,
  tenantTableChecks,
} from "../src/services/readModelCheckService.js";

const tenantCheck = tenantTableChecks.find(({ name }) => name === "tenant")!;
const attributeCheck: TableCheck = {
  name: "tenant_certified_attribute",
  keyColumns: ["tenant_id", "attribute_id"],
};

describe("diffRows", () => {
  it("returns no differences for equal rows", () => {
    const row = { id: "t1", metadata_version: 3, name: "Tenant" };
    expect(diffRows(tenantCheck, [row], [row])).toEqual([]);
  });

  it("ignores contact_id on the tenant table", () => {
    const legacy = { id: "t1", metadata_version: 3 };
    expect(
      diffRows(tenantCheck, [legacy], [{ ...legacy, contact_id: "c1" }])
    ).toEqual([]);
  });

  it("treats an epoch onboarded_at as NULL", () => {
    expect(
      diffRows(
        tenantCheck,
        [{ id: "t1", onboarded_at: null }],
        [{ id: "t1", onboarded_at: new Date(0) }]
      )
    ).toEqual([]);
    expect(epochAsNull(new Date(1))).toEqual(new Date(1));
  });

  it("reports missing and unexpected rows by key", () => {
    expect(
      diffRows(
        tenantCheck,
        [{ id: "t1", metadata_version: 1 }],
        [{ id: "t2", metadata_version: 1 }]
      )
    ).toEqual([
      { check: "tenant:missing_in_v3", key: "t1" },
      { check: "tenant:unexpected_in_v3", key: "t2" },
    ]);
  });

  it("reports changed rows with the changed column names only", () => {
    const base = { tenant_id: "t1", attribute_id: "a1", metadata_version: 1 };
    expect(
      diffRows(attributeCheck, [base], [{ ...base, metadata_version: 2 }])
    ).toEqual([
      {
        check: "tenant_certified_attribute:changed",
        key: "t1/a1",
        columns: ["metadata_version"],
      },
    ]);
  });

  it("compares dates regardless of the Date instance", () => {
    const row = (d: Date) => ({ tenant_id: "t1", attribute_id: "a1", d });
    expect(
      diffRows(
        attributeCheck,
        [row(new Date("2025-01-01T00:00:00Z"))],
        [row(new Date("2025-01-01T00:00:00Z"))]
      )
    ).toEqual([]);
  });

  it("reports duplicated keys instead of hiding them", () => {
    const row = { tenant_id: "t1", attribute_id: "a1" };
    expect(diffRows(attributeCheck, [row], [row, row])).toEqual([
      { check: "tenant_certified_attribute:duplicated_key_v3", key: "t1/a1" },
    ]);
  });
});

describe("checkContacts", () => {
  const legacyIds = new Set(["t1"]);
  const mail = (address: string, ms: number) => ({
    tenantId: "t1",
    address,
    createdAt: new Date(ms),
  });

  it("accepts a contact matching the latest CONTACT_EMAIL", () => {
    expect(
      checkContacts(
        [{ tenantId: "t1", contactId: "c1" }],
        [mail("old@x.it", 1), mail("new@x.it", 2)],
        legacyIds,
        new Map([["c1", "new@x.it"]])
      )
    ).toEqual([]);
  });

  it("detects a contact matching an older email only", () => {
    expect(
      checkContacts(
        [{ tenantId: "t1", contactId: "c1" }],
        [mail("old@x.it", 1), mail("new@x.it", 2)],
        legacyIds,
        new Map([["c1", "old@x.it"]])
      )
    ).toEqual([{ check: "contact:email_mismatch", key: "t1/c1" }]);
  });

  it("detects an unresolved contact", () => {
    expect(
      checkContacts(
        [{ tenantId: "t1", contactId: "c1" }],
        [mail("a@x.it", 1)],
        legacyIds,
        new Map()
      )
    ).toEqual([{ check: "contact:contact_not_found", key: "t1/c1" }]);
  });

  it("detects a missing and an unexpected contactId", () => {
    expect(
      checkContacts(
        [{ tenantId: "t1", contactId: null }],
        [mail("a@x.it", 1)],
        legacyIds,
        new Map()
      )
    ).toEqual([{ check: "contact:missing_contact_id", key: "t1" }]);
    expect(
      checkContacts(
        [{ tenantId: "t1", contactId: "c1" }],
        [],
        legacyIds,
        new Map([["c1", "a@x.it"]])
      )
    ).toEqual([{ check: "contact:unexpected_contact_id", key: "t1/c1" }]);
  });

  it("never puts email addresses in the differences", () => {
    const differences = checkContacts(
      [{ tenantId: "t1", contactId: "c1" }],
      [mail("secret@x.it", 1)],
      legacyIds,
      new Map([["c1", "other@x.it"]])
    );
    expect(JSON.stringify(differences)).not.toContain("@");
  });
});

describe("findDuplicatedSelfcareIds", () => {
  it("reports selfcareIds shared by several tenants", () => {
    expect(
      findDuplicatedSelfcareIds([
        { tenantId: "t2", selfcareId: "s1" },
        { tenantId: "t1", selfcareId: "s1" },
        { tenantId: "t3", selfcareId: "s2" },
        { tenantId: "t4", selfcareId: null },
        { tenantId: "t5", selfcareId: null },
      ])
    ).toEqual([{ check: "tenant:duplicated_selfcare_id", key: "s1: t1,t2" }]);
  });
});

describe("checkFinalVersions", () => {
  const finals = [
    { streamId: "t1", version: 3, deleted: false },
    { streamId: "t2", version: 1, deleted: true },
    { streamId: "t3", version: 0, deleted: false },
  ];

  it("accepts tenants at the final version and no tenant for deleted streams", () => {
    expect(
      checkFinalVersions("readmodel_v3", finals, [
        { id: "t1", metadataVersion: 3 },
        { id: "t3", metadataVersion: 0 },
      ])
    ).toEqual([]);
  });

  it("reports stale, missing, deleted-but-present and unknown tenants", () => {
    expect(
      checkFinalVersions("readmodel_legacy", finals, [
        { id: "t1", metadataVersion: 2 },
        { id: "t2", metadataVersion: 1 },
        { id: "t9", metadataVersion: 0 },
      ])
    ).toEqual([
      {
        check: "final_version:readmodel_legacy:version_mismatch",
        key: "t1 expected=3 found=2",
      },
      { check: "final_version:readmodel_legacy:unexpected_row", key: "t2" },
      { check: "final_version:readmodel_legacy:missing_row", key: "t3" },
      { check: "final_version:readmodel_legacy:unexpected_row", key: "t9" },
    ]);
  });

  it("expects the legacy projection at legacyVersion when the stream ends with SelfcareMappingDeleted", () => {
    const noOpFinals = [
      { streamId: "t1", version: 4, legacyVersion: 3, deleted: false },
    ];
    expect(
      checkFinalVersions("readmodel_legacy", noOpFinals, [
        { id: "t1", metadataVersion: 3 },
      ])
    ).toEqual([]);
    expect(
      checkFinalVersions("readmodel_v3", noOpFinals, [
        { id: "t1", metadataVersion: 4 },
      ])
    ).toEqual([]);
  });
});

describe("diffRows with legacy no-op events", () => {
  const check = tenantTableChecks.find(({ name }) => name === "tenant")!;
  it("ignores metadata_version only for the given tenants", () => {
    const legacy = { id: "t1", metadata_version: 3 };
    const v3 = { id: "t1", metadata_version: 4 };
    expect(diffRows(check, [legacy], [v3], new Set(["t1"]))).toEqual([]);
    expect(diffRows(check, [legacy], [v3])).toEqual([
      { check: "tenant:changed", key: "t1", columns: ["metadata_version"] },
    ]);
  });
});
