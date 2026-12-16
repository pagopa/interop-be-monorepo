import { describe, expect, it } from "vitest";

import { compareRows } from "../src/services/readModelCheckService.js";

describe("tenant V3 readmodel comparison", () => {
  it("returns no differences for equal tenant rows", () => {
    const tenant = {
      id: "tenant-1",
      metadata_version: 3,
      name: "Tenant",
    };

    expect(compareRows([tenant], [tenant])).toBe(0);
  });

  it("ignores tenant contact_id in the legacy/V3 comparison", () => {
    const legacyTenant = {
      id: "tenant-1",
      metadata_version: 3,
      name: "Tenant",
    };
    const v3Tenant = {
      ...legacyTenant,
      contact_id: "contact-1",
    };

    expect(compareRows([legacyTenant], [v3Tenant], ["contact_id"])).toBe(0);
  });

  it("detects missing tenant rows", () => {
    expect(
      compareRows(
        [{ id: "tenant-1", metadata_version: 1 }],
        [{ id: "tenant-2", metadata_version: 1 }]
      )
    ).toBe(2);
  });

  it("detects changed child rows", () => {
    const legacy = [
      {
        tenant_id: "tenant-1",
        attribute_id: "attribute-1",
        metadata_version: 1,
      },
    ];
    const v3 = [
      {
        tenant_id: "tenant-1",
        attribute_id: "attribute-1",
        metadata_version: 2,
      },
    ];

    expect(compareRows(legacy, v3)).toBe(2);
  });
});
